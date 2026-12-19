import { readdir } from 'node:fs/promises'
import type { CalendarData, CalendarPost, CalendarProblem, Format } from '../../shared/calendar'

/** One folder of scheduled posts named `YYYY-MM-DD-<id>`. */
export interface DatedFolder {
  /** How the folder is named in the configuration; prefixes `cf` and problem paths. */
  label: string
  /** The folder on disk. */
  dir: string
  /** The format of every post in the folder. */
  kind: Format
}

const SOURCE = 'dated-folders'
const PREFIX_PATTERN = /^(\d{4})-(\d{2})-(\d{2})-(.+)$/

/**
 * Read a project's own scheduled folders. Each subfolder named
 * `YYYY-MM-DD-<id>` is a planned post on that date. A subfolder whose name
 * has no valid date prefix is reported in `problems`, never guessed.
 */
export async function readDatedFolders(folders: DatedFolder[]): Promise<CalendarData & { problems: CalendarProblem[] }> {
  const posts: CalendarPost[] = []
  const problems: CalendarProblem[] = []

  for (const folder of folders) {
    let names: string[]
    try {
      names = (await readdir(folder.dir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name)
        .sort()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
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
      posts.push({ id: `${cf}#${folder.kind}`, cf, name: parsed.id, kind: folder.kind, date: parsed.date, state: 'planned', dateSource: 'folder' })
    }
  }

  posts.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  return { posts, problems }
}

type ParsedName = { ok: true; date: string; id: string } | { ok: false; reason: string }

/** Split `YYYY-MM-DD-<id>` into a real calendar date and the id. */
export function parseDatedName(name: string): ParsedName {
  const match = PREFIX_PATTERN.exec(name)
  if (!match) return { ok: false, reason: 'name does not start with a YYYY-MM-DD- date prefix' }
  const [, year, month, day, id] = match
  const date = `${year}-${month}-${day}`
  const parsed = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return { ok: false, reason: `${date} is not a valid date` }
  }
  return { ok: true, date, id }
}
