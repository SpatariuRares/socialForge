import { lstat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { CalendarData, CalendarPost, Candidate, PlanControls } from '../../../shared/calendar'
import { postFolder, readDatePrefix, undatedId } from '../checks'
import { listPostIds, POST_ID_PATTERN, type PostState, type ProjectConfig } from '../project'
import type { DatedFolder } from '../sources/datedFolders'
import { readRenderLink } from './renderLink'

export interface PlanningConfig {
  project: ProjectConfig
  datedFolders: DatedFolder[]
  draftFolders: DatedFolder[]
  rendersDir?: string
  /** Today's ISO date in the profile's time zone: no post is planned before it. Defaults to this machine's date. */
  today?: () => string
}

export type EditorialState = 'draft' | 'approved'
export interface Delivery {
  folder: DatedFolder
  name: string
  target?: DatedFolder
  /** The drafts folder of its format, where it goes when it leaves the calendar. */
  draft?: DatedFolder
}

export interface EditTarget {
  contentId: string
  state: EditorialState
  date?: string
  delivery?: Delivery
}

export function stateRoot(project: ProjectConfig, state: PostState): string {
  const name = project.states?.[state] ?? state
  if (!name || name === '.' || name === '..' || basename(name) !== name || name.includes('\\')) {
    throw new Error('Invalid local state folder')
  }
  return join(project.contentDir, name)
}

/** A broken link is still an occupied path. */
export function entry(file: string) {
  return lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
}

function plannedDelivery(post: CalendarPost, config: PlanningConfig): Delivery | undefined {
  const name = postFolder(post.cf)
  const matches = config.datedFolders.filter((f) =>
    f.state !== 'published' && f.kind === post.kind && f.label + '/' + name === post.cf)
  if (matches.length !== 1 || name.slice(0, 10) !== post.date) return
  const drafts = config.draftFolders.filter((f) => f.kind === post.kind)
  return { folder: matches[0], name, target: matches[0], ...(drafts.length === 1 ? { draft: drafts[0] } : {}) }
}

/** Resolve from the project's own render link, never a path from the browser. */
async function draftDelivery(id: string, config: PlanningConfig): Promise<Delivery | undefined> {
  const { rendersDir, draftFolders, datedFolders } = config
  if (!rendersDir || !draftFolders.length) return
  // A relative link, or a junction (Windows) only when it leads inside a draft folder.
  const path = await readRenderLink(join(rendersDir, id), draftFolders.map((f) => f.dir))
  if (path === undefined) return
  const name = basename(path)
  if (name !== id && name !== 'senza-data-' + id && undatedId(name) !== id) return
  const folders = draftFolders.filter((f) => f.dir === dirname(path))
  if (folders.length !== 1 || !(await entry(path))?.isDirectory()) return
  const folder = folders[0]
  const targets = datedFolders.filter((f) => f.kind === folder.kind && f.state !== 'published')
  return { folder, name, target: targets.length === 1 ? targets[0] : undefined }
}

const withoutDate = (name: string) => undatedId(name) ?? name

/** Derive both the advertised controls and the server's allowed targets from a fresh calendar. */
export async function inspectPlan(data: CalendarData, config: PlanningConfig) {
  const posts = new Map<string, EditTarget>()
  const pool = new Map<string, EditTarget>()
  const { project } = config
  const occupied = new Set<string>()
  const ambiguous = new Set<string>()
  const mark = (id: string) => {
    if (occupied.has(id)) ambiguous.add(id)
    occupied.add(id)
  }

  for (const post of data.posts) {
    const id = withoutDate(postFolder(post.cf))
    mark(id)
    if (post.state !== 'planned' || post.dateSource !== 'folder' || post.published || post.permalink ||
        post.queueItem || post.alsoIn?.length || post.readiness === 'published') ambiguous.add(id)
    for (const other of post.alsoIn ?? []) ambiguous.add(withoutDate(postFolder(other.cf)))
  }
  const states = new Map<string, EditorialState>()
  const roots = new Set<string>()
  for (const state of ['published', 'drafts', 'approved'] as const) {
    const root = stateRoot(project, state)
    const stat = await entry(root)
    if (roots.has(root) || (stat && !stat.isDirectory())) throw new Error('Invalid local state folders')
    roots.add(root)
    for (const id of await listPostIds(root)) {
      if (state === 'published' || states.has(id) || readDatePrefix(id).status !== 'undated') ambiguous.add(withoutDate(id))
      else states.set(id, state === 'drafts' ? 'draft' : 'approved')
    }
  }

  const uncertain = data.problems?.some((p) => p.source === 'queue' || p.source === 'dated-folders')
  if (!uncertain) {
    for (const post of data.posts) {
      const delivery = plannedDelivery(post, config)
      const id = delivery && undatedId(delivery.name)
      if (!id || !POST_ID_PATTERN.test(id) || ambiguous.has(id)) continue
      const state = states.get(id)
      if (state && post.readiness === state) posts.set(post.id, { contentId: id, date: post.date, state, delivery })
    }
    for (const candidate of data.candidatePool ?? []) {
      const id = candidate.id
      if (!POST_ID_PATTERN.test(id) || ambiguous.has(id) || occupied.has(id) || !candidate.cf || !candidate.state) continue
      const state = states.get(id)
      if (!state || state !== (candidate.state === 'approved' ? 'approved' : 'draft')) continue
      const delivery = await draftDelivery(id, config)
      pool.set(id, { contentId: id, state, delivery })
    }
  }

  const controls = (target: EditTarget): PlanControls => {
    if (!target.delivery?.target) return { status: true }
    return target.date && target.delivery.draft ? { move: true, status: true, unplan: true } : { move: true, status: true }
  }
  const decorate = <T extends CalendarPost | Candidate>(item: T, targets: Map<string, EditTarget>): T => {
    const target = targets.get(item.id)
    return target ? { ...item, editable: controls(target) } : item
  }
  const candidate = (item: Candidate) => decorate(item, pool)
  const calendar: CalendarData = {
    ...data, planning: true,
    posts: data.posts.map((item) => decorate(item, posts)),
    candidatePool: data.candidatePool?.map(candidate),
    candidates: data.candidates?.map((day) => ({ ...day, candidates: day.candidates.map(candidate) })),
  }
  return { calendar, posts, pool }
}
