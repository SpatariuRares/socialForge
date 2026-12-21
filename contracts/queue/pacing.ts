// The pacing rules of the queue contract: the least time between two
// publications, and the quiet hours, a window of the day read in a time
// zone, in which nothing is published. The publisher postpones an item that
// breaks them (reasons `spacing` and `quiet-hours` of a round report); Studio
// warns about a slot that would, with the same predicates.
//
// Plain TypeScript with no imports outside this folder: each package imports
// it by relative source path.

/** A window of the day, `HH:MM` to `HH:MM` (it can run past midnight), read in an IANA time zone. */
export interface QuietHours {
  from: string
  to: string
  timeZone: string
}

export interface Pacing {
  /** The least time between two publications, in minutes; 0 for none. */
  spacingMinutes: number
  quietHours?: QuietHours
}

export const DEFAULT_SPACING_MINUTES = 120
/** The time zone of the quiet hours when none is set. */
export const DEFAULT_TIME_ZONE = 'UTC'

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** `HH:MM-HH:MM` with two different times as a window, or null when it is not one. */
export function quietWindow(text: string): { from: string; to: string } | null {
  const [from, to, ...rest] = text.split('-').map((part) => part.trim())
  return rest.length === 0 && TIME.test(from ?? '') && TIME.test(to ?? '') && from !== to ? { from: from!, to: to! } : null
}

export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** Whether `now` falls inside the quiet hours, read in their time zone. */
export function inQuietHours(pacing: Pick<Pacing, 'quietHours'>, now: Date): boolean {
  const window = pacing.quietHours
  if (!window) return false
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: window.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  return window.from < window.to ? time >= window.from && time < window.to : time >= window.from || time < window.to
}

/** Whether a publication at `now` would be closer than the spacing to the last one, at `last` (ms, NaN for none). */
export function tooClose(pacing: Pick<Pacing, 'spacingMinutes'>, now: Date, last: number): boolean {
  return pacing.spacingMinutes > 0 && !Number.isNaN(last) && now.getTime() - last < pacing.spacingMinutes * 60_000
}
