import { delimiter, isAbsolute } from 'node:path'
import { isTimeZone } from '../../../shared/timeZone'
import { wholeNumberFromEnv } from '../../env'
import { DEFAULT_SPACING_MINUTES, quietWindow } from '../../../../../contracts/queue/pacing'

export { DEFAULT_SPACING_MINUTES }

/** The rules of scheduling, from `STUDIO_*` environment variables. No time of day is built in. */
export interface SchedulingConfig {
  /** The times of day suggested for a post, `HH:MM`, sorted. None unless configured. */
  times: string[]
  /** Another item closer than this, in minutes, gives a warning. */
  spacingMinutes: number
  /** A window of the day, `HH:MM` to `HH:MM` (it can run past midnight), read in `timeZone` (UTC without one), that gives a warning. */
  quietHours?: { from: string; to: string }
  /** The Instagram account a recorded publication.json names, without `@`. */
  account?: string
  /** Explicit additional trusted roots for scheduling media only. */
  mediaRoots?: string[]
  /** The profile's IANA time zone: slots are written with its offset (this machine's without it) and the quiet hours read in it (UTC without it, as the publisher). */
  timeZone?: string
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * - `STUDIO_SCHEDULE_TIMES`: the suggested times, a comma-separated list of `HH:MM`;
 * - `STUDIO_SCHEDULE_SPACING_MINUTES`: the spacing, default 120;
 * - `STUDIO_QUIET_HOURS`: `HH:MM-HH:MM`, none by default, read in `STUDIO_TIMEZONE` (UTC without it), as the publisher reads `PUBLISH_QUIET_HOURS` in `PUBLISH_TIME_ZONE`;
 * - `STUDIO_INSTAGRAM_ACCOUNT`: the account recorded in publication.json, `@` optional;
 * - `STUDIO_MEDIA_ROOTS`: additional absolute scheduling media roots, separated by the OS path delimiter;
 * - `STUDIO_TIMEZONE`: the IANA time zone of the profile, this machine's by default.
 *
 * Throws on a value it cannot read.
 */
export function schedulingConfigFromEnv(env: NodeJS.ProcessEnv): SchedulingConfig {
  const rawTimes = env.STUDIO_SCHEDULE_TIMES?.trim()
  const times = rawTimes ? rawTimes.split(',').map((time) => time.trim()).filter((time) => time !== '') : []
  for (const time of times) {
    if (!TIME.test(time)) throw new Error(`STUDIO_SCHEDULE_TIMES: "${time}" is not a time HH:MM`)
  }
  const spacingMinutes = wholeNumberFromEnv(env, 'STUDIO_SCHEDULE_SPACING_MINUTES', DEFAULT_SPACING_MINUTES, 0)
  const config: SchedulingConfig = { times: [...new Set(times)].sort(), spacingMinutes }
  const rawMediaRoots = env.STUDIO_MEDIA_ROOTS
  if (rawMediaRoots !== undefined) {
    const roots = rawMediaRoots.split(delimiter)
    if (roots.some((root) => root.trim() === '')) throw new Error('STUDIO_MEDIA_ROOTS: entries must not be empty')
    if (roots.some((root) => !isAbsolute(root))) throw new Error('STUDIO_MEDIA_ROOTS: every entry must be an absolute path')
    config.mediaRoots = roots
  }
  const quiet = env.STUDIO_QUIET_HOURS?.trim()
  if (quiet) {
    const window = quietWindow(quiet)
    if (!window) throw new Error(`STUDIO_QUIET_HOURS: "${quiet}" must be HH:MM-HH:MM, two different times`)
    config.quietHours = window
  }
  const account = env.STUDIO_INSTAGRAM_ACCOUNT?.trim().replace(/^@/, '')
  if (account) {
    if (!/^[A-Za-z0-9._]{1,30}$/.test(account)) throw new Error(`STUDIO_INSTAGRAM_ACCOUNT: "${account}" is not an Instagram account`)
    config.account = account
  }
  const timeZone = env.STUDIO_TIMEZONE?.trim()
  if (timeZone) {
    if (!isTimeZone(timeZone)) throw new Error(`STUDIO_TIMEZONE: "${timeZone}" is not an IANA time zone`)
    config.timeZone = timeZone
  }
  return config
}
