/**
 * Checks shared by the sources: what a real calendar day is and how a post
 * folder name carries a date.
 */

/** Whether `YYYY-MM-DD` names a day that exists (no 2026-02-30). */
export function isRealDay(date: string): boolean {
  const [year, month, day] = date.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
}

/** A folder name that starts with a `YYYY-MM-DD` date, alone or followed by `-<id>`. */
const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})(?:-(.+))?$/

export type DatePrefix =
  /** `YYYY-MM-DD-<id>` (or `YYYY-MM-DD`) with a real day; `id` is undefined without one. */
  | { status: 'dated'; date: string; id?: string }
  /** The name does not start with a `YYYY-MM-DD` date: the post has no date. */
  | { status: 'undated'; reason: string }
  /** The name starts with a `YYYY-MM-DD` date that is not a real day: reported, never guessed. */
  | { status: 'malformed'; reason: string }

/**
 * Read the `YYYY-MM-DD` prefix of a post folder name, the project convention
 * of the contract's layout.json.
 */
export function readDatePrefix(name: string): DatePrefix {
  const match = DATE_PREFIX.exec(name)
  if (!match) return { status: 'undated', reason: 'name does not start with a YYYY-MM-DD- date prefix' }
  const [, date, id] = match
  if (!isRealDay(date)) return { status: 'malformed', reason: `${date} is not a valid date` }
  return id === undefined ? { status: 'dated', date } : { status: 'dated', date, id }
}
