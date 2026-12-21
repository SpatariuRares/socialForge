import type { CalendarData, CalendarPost, CalendarProblem, Format } from '../../../shared/calendar'
import { calendarId, readDatePrefix } from '../../../shared/postIdentity'
import { listNames } from '../../fs'

/** One folder of scheduled posts named `YYYY-MM-DD-<id>`. */
export interface DatedFolder {
  /** How the folder is named in the configuration; prefixes `cf` and problem paths. */
  label: string
  /** The folder on disk. */
  dir: string
  /** The format of every post in the folder. */
  kind: Format
  /** The state of every post in the folder: `planned` (the default) or `published`. */
  state?: DatedFolderState
}

export const DATED_FOLDER_STATES = ['planned', 'published'] as const
export type DatedFolderState = (typeof DATED_FOLDER_STATES)[number]

export function isDatedFolderState(value: unknown): value is DatedFolderState {
  return (DATED_FOLDER_STATES as readonly unknown[]).includes(value)
}

const SOURCE = 'dated-folders'

/**
 * Read a project's own scheduled folders. Each subfolder named
 * `YYYY-MM-DD-<id>` is a post on that date, in the folder's state (planned
 * by default). A subfolder whose name
 * has no valid date prefix is reported in `problems`, never guessed.
 */
export async function readDatedFolders(folders: DatedFolder[]): Promise<CalendarData & { problems: CalendarProblem[] }> {
  const posts: CalendarPost[] = []
  const problems: CalendarProblem[] = []

  for (const folder of folders) {
    const names = await listNames(folder.dir)
    if (names === undefined) {
      problems.push({ source: SOURCE, path: folder.label, message: 'folder not found' })
      continue
    }

    for (const name of names) {
      const cf = `${folder.label}/${name}`
      const parsed = parseDatedName(name)
      if (!parsed.ok) {
        problems.push({ source: SOURCE, path: cf, message: parsed.reason })
        continue
      }
      posts.push({ id: calendarId(cf, folder.kind), cf, name: parsed.id, kind: folder.kind, date: parsed.date, state: folder.state ?? 'planned', dateSource: 'folder' })
    }
  }

  posts.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  return { posts, problems }
}

type ParsedName = { ok: true; date: string; id: string } | { ok: false; reason: string }

/** Split `YYYY-MM-DD-<id>` into a real calendar date and the id. */
export function parseDatedName(name: string): ParsedName {
  const prefix = readDatePrefix(name)
  if (prefix.status === 'malformed') return { ok: false, reason: prefix.reason }
  if (prefix.status === 'undated' || prefix.id === undefined) {
    return { ok: false, reason: 'name does not start with a YYYY-MM-DD- date prefix' }
  }
  return { ok: true, date: prefix.date, id: prefix.id }
}
