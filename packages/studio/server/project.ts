import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { CalendarData, CalendarPost, CalendarProblem } from '../shared/calendar'
import { validFormats } from './candidates/folders'
import { readDatePrefix } from './checks'
import { parsePublication } from './publication'

/** The three post states of the ReelForge contract (`contract/layout.json`). */
export type PostState = 'drafts' | 'approved' | 'published'

export interface ProjectConfig {
  /** The project's content folder (`[folders] content` of reelforge.toml). */
  contentDir: string
  /**
   * The state folder names, when the project renames them (`[states]` of
   * reelforge.toml). The defaults are the state names.
   */
  states?: Partial<Record<PostState, string>>
}

/** From layout.json: a folder name that can be a post id. */
const POST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

const SOURCE = 'project'

/**
 * Read the posts of a project and place each one on its day.
 *
 * - A published post is dated by its `publication.json` only. A published
 *   post without it is not shown, whatever its folder name.
 * - A draft or approved post whose folder name starts with a real
 *   `YYYY-MM-DD` date is a `planned` post on that day (date source
 *   `folder`), once per format of its copy.json. A malformed prefix, or a
 *   dated post whose copy.json names no format, is reported in `problems`,
 *   never guessed. Undated folders are not shown.
 *
 * `handoff.json` and `delivery.json` are never read (`not_date_sources` of
 * layout.json).
 */
export async function readProjectCalendar(config: ProjectConfig): Promise<CalendarData & { problems: CalendarProblem[] }> {
  if (!(await isDirectory(config.contentDir))) {
    throw new Error(`content folder not found: ${config.contentDir}`)
  }

  const posts: CalendarPost[] = []
  const problems: CalendarProblem[] = []
  const publishedFolder = config.states?.published ?? 'published'
  for (const postId of await listPostIds(join(config.contentDir, publishedFolder))) {
    posts.push(...(await readPublishedPost(config.contentDir, `${publishedFolder}/${postId}`)))
  }
  for (const state of ['approved', 'drafts'] as const) {
    const stateFolder = config.states?.[state] ?? state
    for (const postId of await listPostIds(join(config.contentDir, stateFolder))) {
      const prefix = readDatePrefix(postId)
      if (prefix.status === 'undated') continue
      const cf = `${stateFolder}/${postId}`
      if (prefix.status === 'malformed') {
        problems.push({ source: SOURCE, path: cf, message: prefix.reason })
        continue
      }
      const copy = await readJson(join(config.contentDir, cf, 'copy.json'))
      const formats = validFormats((copy as { formats?: unknown } | undefined)?.formats)
      if (!formats) {
        problems.push({ source: SOURCE, path: cf, message: 'copy.json has no formats: the format is not guessed' })
        continue
      }
      const name = nameOf(copy, cf)
      for (const kind of formats) {
        posts.push({ id: `${cf}#${kind}`, cf, name, kind, date: prefix.date, state: 'planned', dateSource: 'folder' })
      }
    }
  }
  posts.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  problems.sort((a, b) => a.path.localeCompare(b.path))
  return { posts, problems }
}

async function readPublishedPost(contentDir: string, cf: string): Promise<CalendarPost[]> {
  const folder = join(contentDir, cf)
  const record = await readJson(join(folder, 'publication.json'))
  if (record === undefined) return []

  const result = parsePublication(record)
  if (!result.ok) {
    console.warn(`Skipping ${cf}: publication.json ${result.field || 'record'} is invalid (${result.reason})`)
    return []
  }

  const name = nameOf(await readJson(join(folder, 'copy.json')), cf)
  const { date, formats, url } = result.publication
  return formats.map((kind) => ({ id: `${cf}#${kind}`, cf, name, kind, date, state: 'published' as const, dateSource: 'publication' as const, permalink: url }))
}

/** The post's display name: `name` of copy.json when present, else the post id. */
function nameOf(copy: unknown, cf: string): string {
  const name = (copy as { name?: unknown } | undefined)?.name
  return typeof name === 'string' && name.trim() !== '' ? name : cf.slice(cf.indexOf('/') + 1)
}

async function listPostIds(stateDir: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(stateDir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  return entries
    .filter((entry) => entry.isDirectory() && POST_ID_PATTERN.test(entry.name))
    .map((entry) => entry.name)
    .sort()
}

/** Parse a JSON file; undefined when it does not exist or is not valid JSON. */
async function readJson(path: string): Promise<unknown> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  try {
    return JSON.parse(text)
  } catch {
    console.warn(`Skipping ${path}: not valid JSON`)
    return undefined
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}
