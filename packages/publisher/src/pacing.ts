// Spacing and quiet hours, from the Worker's vars (wrangler.jsonc `vars`).
//
// - PUBLISH_SPACING_MINUTES: the least time between two publications, in
//   minutes, counted from the newest media on the profile and from each item
//   published in the same round. Default 120; 0 turns it off.
// - PUBLISH_QUIET_HOURS: `HH:MM-HH:MM`, a window of the day (it can run past
//   midnight) in which nothing is published. Empty, the default: none.
// - PUBLISH_TIME_ZONE: the IANA time zone the quiet hours are read in.
//   Default UTC.
//
// A value that cannot be read gives a warning in the report and its default:
// a typo never stops publishing.

export interface Pacing {
  spacingMinutes: number
  quietHours?: { from: string; to: string; timeZone: string }
  /** Why a var was not used as written. */
  warnings: string[]
}

export interface PacingVars {
  PUBLISH_SPACING_MINUTES?: string
  PUBLISH_QUIET_HOURS?: string
  PUBLISH_TIME_ZONE?: string
}

export const DEFAULT_SPACING_MINUTES = 120
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function pacingFromVars(vars: PacingVars): Pacing {
  const warnings: string[] = []
  let spacingMinutes = DEFAULT_SPACING_MINUTES
  const spacing = vars.PUBLISH_SPACING_MINUTES?.trim()
  if (spacing) {
    if (/^\d+$/.test(spacing)) spacingMinutes = Number(spacing)
    else warnings.push(`PUBLISH_SPACING_MINUTES: "${spacing}" is not a whole number of minutes, ${DEFAULT_SPACING_MINUTES} used`)
  }

  let timeZone = 'UTC'
  const zone = vars.PUBLISH_TIME_ZONE?.trim()
  if (zone) {
    if (isTimeZone(zone)) timeZone = zone
    else warnings.push(`PUBLISH_TIME_ZONE: "${zone}" is not a time zone, UTC used`)
  }

  const pacing: Pacing = { spacingMinutes, warnings }
  const quiet = vars.PUBLISH_QUIET_HOURS?.trim()
  if (quiet) {
    const [from, to, ...rest] = quiet.split('-').map((part) => part.trim())
    if (rest.length === 0 && TIME.test(from ?? '') && TIME.test(to ?? '') && from !== to) pacing.quietHours = { from: from!, to: to!, timeZone }
    else warnings.push(`PUBLISH_QUIET_HOURS: "${quiet}" is not HH:MM-HH:MM with two different times, no quiet hours used`)
  }
  return pacing
}

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** Whether `now` falls inside the quiet hours. */
export function inQuietHours(pacing: Pacing, now: Date): boolean {
  const window = pacing.quietHours
  if (!window) return false
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: window.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  return window.from < window.to ? time >= window.from && time < window.to : time >= window.from || time < window.to
}

/** Whether a publication at `now` would be closer than the spacing to the last one, at `last` (ms, NaN for none). */
export function tooClose(pacing: Pacing, now: Date, last: number): boolean {
  return pacing.spacingMinutes > 0 && !Number.isNaN(last) && now.getTime() - last < pacing.spacingMinutes * 60_000
}
