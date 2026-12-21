// Spacing and quiet hours, from the Worker's vars (wrangler.jsonc `vars`).
// The rules themselves are the queue contract's (contracts/queue/pacing.ts),
// which Studio's scheduling warnings use too.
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
import { DEFAULT_SPACING_MINUTES, DEFAULT_TIME_ZONE, isTimeZone, quietWindow, type Pacing as Rules } from '../../../contracts/queue/pacing'

export { DEFAULT_SPACING_MINUTES, inQuietHours, tooClose } from '../../../contracts/queue/pacing'

export interface Pacing extends Rules {
  /** Why a var was not used as written. */
  warnings: string[]
}

export interface PacingVars {
  PUBLISH_SPACING_MINUTES?: string
  PUBLISH_QUIET_HOURS?: string
  PUBLISH_TIME_ZONE?: string
}

export function pacingFromVars(vars: PacingVars): Pacing {
  const warnings: string[] = []
  let spacingMinutes = DEFAULT_SPACING_MINUTES
  const spacing = vars.PUBLISH_SPACING_MINUTES?.trim()
  if (spacing) {
    if (/^\d+$/.test(spacing)) spacingMinutes = Number(spacing)
    else warnings.push(`PUBLISH_SPACING_MINUTES: "${spacing}" is not a whole number of minutes, ${DEFAULT_SPACING_MINUTES} used`)
  }

  let timeZone = DEFAULT_TIME_ZONE
  const zone = vars.PUBLISH_TIME_ZONE?.trim()
  if (zone) {
    if (isTimeZone(zone)) timeZone = zone
    else warnings.push(`PUBLISH_TIME_ZONE: "${zone}" is not a time zone, UTC used`)
  }

  const pacing: Pacing = { spacingMinutes, warnings }
  const quiet = vars.PUBLISH_QUIET_HOURS?.trim()
  if (quiet) {
    const window = quietWindow(quiet)
    if (window) pacing.quietHours = { ...window, timeZone }
    else warnings.push(`PUBLISH_QUIET_HOURS: "${quiet}" is not HH:MM-HH:MM with two different times, no quiet hours used`)
  }
  return pacing
}
