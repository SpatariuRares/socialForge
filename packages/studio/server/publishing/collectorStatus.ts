/**
 * The Insights collector's status, `analytics/status.json` in the profile's
 * private bucket (contracts/analytics): when Instagram stopped the
 * collection (a missing permission, an expired or revoked token, a rate
 * limit), the calendar shows it as a problem saying what happened and what
 * to do. Nothing is shown while the collector is collecting or has written
 * no status. Studio only reads the file; the collector is its writer.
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

/** The problem the status in `text` makes, or undefined while collecting. */
export function statusProblem(text: string | undefined, path: string): CalendarProblem | undefined {
  if (text === undefined) return undefined
  const read = readStatus(text)
  if (!read.ok) return { source: 'analytics', path, message: `the status of the Insights collector is refused (${read.reason})` }
  const { status } = read
  if (status.state === 'ok') return undefined
  const when = status.state === 'rate-limited' ? `paused until ${status.resume_after}` : `stopped since ${status.since}`
  const message = `Insights collection ${when}: ${status.message}. What to do: ${status.action}.`
  return { source: 'analytics', path, message: scrubToken(message) }
}

/** The calendar with the collector's status added to its problems. */
export function withCollectorStatus(source: CalendarSource, options: { read: StatusReader; path: string }): CalendarSource {
  return async () => {
    const data = await source()
    let problem: CalendarProblem | undefined
    try {
      problem = statusProblem(await options.read(), options.path)
    } catch (error) {
      problem = { source: 'analytics', path: options.path, message: `the status of the Insights collector was not read: ${scrubToken((error as Error).message)}` }
    }
    return problem === undefined ? data : { ...data, problems: [...(data.problems ?? []), problem] }
  }
}
