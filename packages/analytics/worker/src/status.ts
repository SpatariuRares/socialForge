// What stops a profile's run, and the status file that tells the owner
// (analytics/status.json, contracts/analytics/status.ts). A refused
// permission or token and a rate limit concern the account, not one media:
// the run stops at the first one, since every other call would be refused
// too. A rate limit also pauses the collection until `resume_after`; the
// readings already stored stay, and the next run takes only what is still
// open, so nothing is skipped or read twice.
//
// The file is written only when the state changes: never while the
// collection has never stopped, and once for a stop that lasts.
import {
  INSIGHTS_PERMISSION,
  readStatus,
  scrubToken,
  STATUS_KEY,
  STATUS_VERSION,
  type CollectorStatus,
} from '../../../../contracts/analytics/status'
import { readText, type AnalyticsBucket } from './bucket'
import { InsightsError, type Usage } from './graph'

/** A stopped run, as the status file records it (without `version` and `since`). */
export type Stop = Omit<CollectorStatus, 'version' | 'since'>

/** Meta's rate-limit codes: app (4), user (17), custom (613), application (341), Instagram BUC (80002); 32 is the page limit. */
const RATE_LIMIT_CODES = new Set([4, 17, 32, 341, 613, 80002])

/** Usage at or above this percentage of a limit pauses the run before Instagram refuses. */
export const USAGE_PAUSE_PERCENT = 95

/** Without an estimate from Instagram, a pause lasts until the next hourly run. */
const DEFAULT_PAUSE_MINUTES = 60

const RESUMES = 'collection resumes on its own at the next hourly run'
const LOG_IN_AGAIN = `seed a new token: log in again with the publisher (packages/publisher/README.md), granting ${INSIGHTS_PERMISSION}; ${RESUMES}`

const codes = (error: InsightsError) => ({
  ...(error.code !== undefined && { code: error.code }),
  ...(error.subcode !== undefined && { subcode: error.subcode }),
})

function pause(now: Date, usage: Usage | undefined, message: string, extra: Partial<Stop> = {}): Stop {
  const minutes = usage?.regainMinutes !== undefined && usage.regainMinutes > 0 ? usage.regainMinutes : DEFAULT_PAUSE_MINUTES
  const resume = new Date(now.getTime() + minutes * 60_000).toISOString()
  return { state: 'rate-limited', message, action: `nothing to do: the collection is paused and resumes on its own after ${resume}`, ...extra, resume_after: resume }
}

/** The account-level stop `error` means, or undefined when it concerns only its media (a refused metric, code 100, among them). */
export function stopOf(error: unknown, now: Date): Stop | undefined {
  if (!(error instanceof InsightsError)) return undefined
  const said = error.message
  if (error.status === 429 || (error.code !== undefined && RATE_LIMIT_CODES.has(error.code)))
    return pause(now, error.usage, `Instagram limits the rate of calls (${said})`, codes(error))
  if (error.code === 10 || (error.code !== undefined && error.code >= 200 && error.code <= 299))
    return {
      state: 'permission',
      permission: INSIGHTS_PERMISSION,
      ...codes(error),
      message: `Instagram refused the Insights: the token lacks the ${INSIGHTS_PERMISSION} permission (${said})`,
      action: LOG_IN_AGAIN,
    }
  if (error.code === 190) {
    const why =
      error.subcode === 463 ? 'the token has expired'
      : error.subcode === 460 ? 'the token is no longer valid: the account password changed'
      : error.subcode === 458 ? 'the token is no longer valid: the app was removed from the account'
      : 'the token is no longer valid (revoked or invalid)'
    return { state: 'token', ...codes(error), message: `Instagram refused the token: ${why} (${said})`, action: LOG_IN_AGAIN }
  }
  return undefined
}

/** The pause the usage of a successful answer calls for, before Instagram refuses. */
export function usageStop(usage: Usage | undefined, now: Date): Stop | undefined {
  if (usage === undefined || usage.percent < USAGE_PAUSE_PERCENT) return undefined
  return pause(now, usage, `the calls reached ${usage.percent}% of Instagram's rate limit`)
}

/** The stop a token.json the collector cannot use means. */
export const tokenStop = (problem: string): Stop => ({ state: 'token', message: problem, action: LOG_IN_AGAIN })

/** The status of the last run, undefined when there is none or it cannot be read (the collector then writes a new one). */
export async function previousStatus(bucket: AnalyticsBucket): Promise<CollectorStatus | undefined> {
  const text = await readText(bucket, STATUS_KEY)
  if (text === null) return undefined
  const read = readStatus(text)
  return read.ok ? read.status : undefined
}

/** The moment until which `status` pauses the collection, when it is still to come. */
export function pausedUntil(status: CollectorStatus | undefined, now: Date): string | undefined {
  if (status?.state !== 'rate-limited' || status.resume_after === undefined) return undefined
  return Date.parse(status.resume_after) > now.getTime() ? status.resume_after : undefined
}

/**
 * Write the status this run ends with. `stop` is what stopped it; without
 * one, the run is `ok` when Instagram answered at least once or a pause has
 * ended, otherwise the previous state stands (nothing proved it gone).
 * Every text goes through `safe` and `scrubToken`: the file never holds the token.
 */
export async function recordStatus(
  bucket: AnalyticsBucket,
  previous: CollectorStatus | undefined,
  run: { stop?: Stop; answered: boolean; now: Date; safe: (text: string) => string },
): Promise<void> {
  const { stop, answered, now, safe } = run
  const cleared = previous === undefined || previous.state === 'ok' || answered || (previous.state === 'rate-limited' && pausedUntil(previous, now) === undefined)
  if (stop === undefined && !cleared) return
  const next: Omit<CollectorStatus, 'since'> = stop === undefined ? { version: STATUS_VERSION, state: 'ok' } : { version: STATUS_VERSION, ...stop }
  for (const field of ['message', 'action'] as const) if (next[field] !== undefined) next[field] = scrubToken(safe(next[field]))
  const same = (a: object, b: object) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())
  if (previous !== undefined) {
    const { since: _since, ...before } = previous
    if (same(before, next)) return
  } else if (next.state === 'ok') return
  const { version, state, ...rest } = next
  const status: CollectorStatus = { version, state, since: now.toISOString(), ...rest }
  await bucket.put(STATUS_KEY, `${JSON.stringify(status, null, 2)}\n`, { httpMetadata: { contentType: 'application/json' } })
}
