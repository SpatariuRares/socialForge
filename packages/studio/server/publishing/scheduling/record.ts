/**
 * Record a published queue item in its post folder, the way `reelforge
 * record` does (ReelForge contract, `publication.schema.json` and
 * `layout.json`): `publication.json` beside copy.json, then the post folder
 * moved to the published state with every file in it. Studio never imports
 * ReelForge: it follows the contract's files.
 *
 * `planRecord` reads only and says what would change; `applyRecord` makes
 * those changes. Everything is checked before anything is written: the same
 * record again changes nothing, other data for a post already recorded, or a
 * permalink recorded for another post, is refused.
 */
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Format } from '../../../shared/calendar'
import { postFolder, readDatePrefix, undatedId } from '../../../shared/postIdentity'
import { listFolders, readText, realPathInside } from '../../fs'
import { parsePermalink } from '../permalink'
import { POST_ID_PATTERN, type PostState } from '../project'
import { parsePublication, type Publication } from '../publication'

const FILE = 'publication.json'
const STATES: PostState[] = ['drafts', 'approved', 'published']

export interface RecordInput {
  /** The project's content folder. */
  contentDir: string
  /** The state folder names, when the project renames them. */
  states?: Partial<Record<PostState, string>>
  /** The post folder the item names (`cf`), `<state folder>/<post id>`. */
  cf: string | null
  /** The permalink of the outcome. */
  permalink: string | undefined
  /** The day the item went out, `YYYY-MM-DD`. */
  date: string
  account: string | undefined
  format: Format
  itemId: string
  /** A post published by hand may still be a draft: it moves from drafts to published too. */
  fromDrafts?: boolean
}

export interface RecordPlan {
  publication: Publication
  /** What would change, one line each, paths relative to the content folder; empty when the post is already recorded so. */
  changes: string[]
  /** The post folder now, the folder it moves to, and whether publication.json is written. */
  folder: string
  target: string
  write: boolean
}

export type PlanResult = { ok: true; plan: RecordPlan } | { ok: false; problems: string[] }

export async function planRecord(input: RecordInput): Promise<PlanResult> {
  const refuse = (problem: string): PlanResult => ({ ok: false, problems: [problem] })
  if (input.account === undefined) return refuse('Set STUDIO_INSTAGRAM_ACCOUNT, the account publication.json records.')
  const link = parsePermalink(input.permalink)
  if (!link) return refuse(`The outcome of item ${input.itemId} has no Instagram permalink.`)
  if (input.cf === null || input.cf === '') return refuse(`Item ${input.itemId} names no post folder.`)
  const requestedName = postFolder(input.cf)
  if (!POST_ID_PATTERN.test(requestedName)) return refuse(`Item ${input.itemId} names no post folder.`)

  const publication: Publication = {
    url: `https://www.instagram.com/${link.path === 'reels' ? 'reel' : link.path}/${link.shortcode}/`,
    date: input.date,
    account: input.account,
    formats: [input.format],
  }
  const checked = parsePublication(publication)
  if (!checked.ok) return refuse(`The publication of item ${input.itemId} breaks the contract: ${checked.field} is ${checked.reason}.`)

  const folderOf = (state: PostState) => input.states?.[state] ?? state
  // Only external deliveries can add a date to the original content ID.
  const separator = input.cf.lastIndexOf('/')
  const external = separator > 0 && !STATES.map(folderOf).includes(input.cf.slice(0, separator))
  const id = external ? undatedId(requestedName) : undefined
  const alias = id && POST_ID_PATTERN.test(id) && readDatePrefix(id).status === 'undated' ? id : undefined
  const exact: PostState[] = []
  const aliases: PostState[] = []
  for (const state of STATES) {
    const folders = await listFolders(join(input.contentDir, folderOf(state)))
    if (folders?.includes(requestedName)) exact.push(state)
    if (alias && folders?.includes(alias)) aliases.push(state)
  }
  if (exact.length && aliases.length) return refuse(`Item ${input.itemId} names an ambiguous post folder. Keep a single matching post in the content folder.`)
  const name = alias && aliases.length ? alias : requestedName
  const found = aliases.length ? aliases : exact
  if (found.length === 0) return refuse(`Post ${name} is in no state of the content folder.`)
  if (found.length > 1) return refuse(`Post ${name} is in more than one state (${found.map(folderOf).join(', ')}): keep a single folder.`)
  if (aliases.length && found[0] === 'drafts' && !input.fromDrafts) {
    return refuse(`Post ${name} is still a draft: approve it before recording a publication from the queue.`)
  }

  const from = `${folderOf(found[0])}/${name}`
  const to = `${folderOf('published')}/${name}`
  const folder = join(input.contentDir, from)
  const target = join(input.contentDir, to)
  if (!(await realPathInside(folder, [input.contentDir]))) return refuse(`Post ${name} is outside the content folder.`)
  const publishedDir = join(input.contentDir, folderOf('published'))
  if ((await listFolders(publishedDir)) !== undefined && !(await realPathInside(publishedDir, [input.contentDir]))) {
    return refuse(`The ${folderOf('published')} folder is outside the content folder.`)
  }

  const existing = await readRecord(folder)
  if (existing === 'unreadable') return refuse(`Post ${name} has a ${FILE} that cannot be read: it is kept unchanged.`)
  if (existing !== undefined && !sameRecord(existing, publication)) {
    return refuse(`Post ${name} is already recorded as ${String(existing.url)} on ${String(existing.date)}: ${FILE} is kept unchanged.`)
  }
  for (const other of (await listFolders(publishedDir)) ?? []) {
    if (other === name) continue
    const record = await readRecord(join(publishedDir, other))
    if (typeof record === 'object' && record.url === publication.url) return refuse(`${publication.url} is already recorded for ${other}.`)
  }

  const write = existing === undefined
  const changes = [...(write ? [`Write ${from}/${FILE}`] : []), ...(from !== to ? [`Move ${from} to ${to}`] : [])]
  return { ok: true, plan: { publication, changes, folder, target, write } }
}

/** Make the changes of a plan. When the move fails, the publication.json just written is removed. */
export async function applyRecord(plan: RecordPlan): Promise<void> {
  if (plan.write) {
    const draft = join(plan.folder, `.${FILE}.tmp`)
    await writeFile(draft, `${JSON.stringify(plan.publication, null, 2)}\n`)
    await rename(draft, join(plan.folder, FILE))
  }
  if (plan.folder === plan.target) return
  try {
    await mkdir(join(plan.target, '..'), { recursive: true })
    await rename(plan.folder, plan.target)
  } catch (error) {
    if (plan.write) await rm(join(plan.folder, FILE), { force: true })
    throw error
  }
}

/** A post's publication.json: undefined without one, `unreadable` when it is not a JSON object. */
async function readRecord(folder: string): Promise<Record<string, unknown> | 'unreadable' | undefined> {
  const text = await readText(join(folder, FILE))
  if (text === undefined) return undefined
  try {
    const value = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : 'unreadable'
  } catch {
    return 'unreadable'
  }
}

/** The same publication, `reader_test` aside, as `reelforge record` compares them. */
function sameRecord(existing: Record<string, unknown>, publication: Publication): boolean {
  const { reader_test: _, ...rest } = existing
  return JSON.stringify(Object.keys(rest).sort().map((key) => [key, rest[key]])) ===
    JSON.stringify(Object.keys(publication).sort().map((key) => [key, publication[key as keyof Publication]]))
}
