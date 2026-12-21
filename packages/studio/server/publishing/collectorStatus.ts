/**
 * The Insights collector's status, `analytics/status.json` in the profile's
 * private bucket (contracts/analytics): when Instagram stopped the
 * collection (a missing permission, an expired or revoked token, a rate
 * limit), the calendar shows it as a problem saying what happened and what
 * to do, and each media the collector skipped on its own (code 10) as one
 * problem naming it. Nothing is shown while the collector is collecting
 * every media or has written no status. Studio only reads the file; the collector is its writer.
 *
 * The text shown never holds a token: any `access_token=` value is replaced
 * (`scrubToken`), and an R2 failure carries no credentials.
 */
import type { CalendarProblem } from '../../shared/calendar'
import { readStatus, scrubToken, STATUS_KEY } from '../../../../contracts/analytics/status'
import type { CalendarSource } from './calendar'
import { r2Client } from './scheduling/r2Client'
import type { R2Config, R2StoreOptions } from './scheduling/r2Store'

/** The text of the status file, undefined when there is none; throws, free of credentials, when it cannot be read. */
export type StatusReader = () => Promise<string | undefined>

export function r2StatusReader(config: R2Config, options: R2StoreOptions = {}): StatusReader {
  const r2 = r2Client(config, options)
  return async () => (await r2.get('private', STATUS_KEY))?.text
}

/** Where the status file is, as a problem of the calendar names it. */
export const statusPath = (config: R2Config) => `${config.privateBucket}/${STATUS_KEY}`

/** The problems the status in `text` makes: the stop, if any, then each media skipped on its own; none while collecting every media. */
export function statusProblems(text: string | undefined, path: string): CalendarProblem[] {
  if (text === undefined) return []
  const read = readStatus(text)
  if (!read.ok) return [{ source: 'analytics', path, message: `the status of the Insights collector is refused (${read.reason})` }]
  const { status } = read
  const problems: CalendarProblem[] = []
  if (status.state !== 'ok') {
    const when = status.state === 'rate-limited' ? `paused until ${status.resume_after}` : `stopped since ${status.since}`
    problems.push({ source: 'analytics', path, message: scrubToken(`Insights collection ${when}: ${status.message}. What to do: ${status.action}.`) })
  }
  for (const media of status.media ?? [])
    problems.push({
      source: 'analytics',
      path,
      message: scrubToken(`Insights of media ${media.id} not read since ${status.since}: ${media.message}. The collector tries it again at its next hourly run.`),
    })
  return problems
}

/** The status file, with where it is for a problem. */
export interface StatusFile {
  read: StatusReader
  path: string
}

/** The calendar with the collector's status added to its problems. */
export function withCollectorStatus(source: CalendarSource, options: StatusFile): CalendarSource {
  return async () => {
    const data = await source()
    let problems: CalendarProblem[]
    try {
      problems = statusProblems(await options.read(), options.path)
    } catch (error) {
      problems = [{ source: 'analytics', path: options.path, message: `the status of the Insights collector was not read: ${scrubToken((error as Error).message)}` }]
    }
    return problems.length === 0 ? data : { ...data, problems: [...(data.problems ?? []), ...problems] }
  }
}
