// The Instagram profiles the Worker serves, from the PROFILES var of
// wrangler.jsonc. Each profile names its own private bucket binding, its own
// token secret and, optionally, its own pacing; nothing is shared between them.
// Without PROFILES the Worker serves one profile, as it always did: the QUEUE
// binding, the INSTAGRAM_ACCESS_TOKEN secret and the PUBLISH_* vars.
import type { PacingVars } from './pacing'

export interface Profile {
  /** The profile's name in logs, as Studio names it (for example `spati`). Undefined for the single legacy profile. */
  id?: string
  /** The name of the R2 binding of the profile's private bucket. */
  queue: string
  /** The name of the Worker secret that seeds the profile's token.json. */
  secret: string
  /** The profile's pacing: its own fields, else the Worker's PUBLISH_* vars. */
  pacing: PacingVars
}

/** An entry of PROFILES the Worker skipped, and why. */
export interface ProfileProblem {
  profile?: string
  message: string
}

export type ProfilesRead =
  | { ok: true; profiles: Profile[]; problems: ProfileProblem[] }
  | { ok: false; error: string }

export const LEGACY_QUEUE = 'QUEUE'
export const LEGACY_SECRET = 'INSTAGRAM_ACCESS_TOKEN'
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)

/**
 * A profile's spacing as pacing reads it: a finite JSON number or a string;
 * undefined when absent or blank, null when it is neither (reported).
 */
function spacingOf(value: unknown): string | undefined | null {
  if (value === undefined || (typeof value === 'string' && value.trim() === '')) return undefined
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null
  return typeof value === 'string' ? value.trim() : null
}

/** The profiles of `env`. Wrangler gives PROFILES as JSON; a string holding JSON is read too. */
export function profilesFromEnv(env: PacingVars & { PROFILES?: unknown }): ProfilesRead {
  const defaults: PacingVars = {
    PUBLISH_SPACING_MINUTES: env.PUBLISH_SPACING_MINUTES,
    PUBLISH_QUIET_HOURS: env.PUBLISH_QUIET_HOURS,
    PUBLISH_TIME_ZONE: env.PUBLISH_TIME_ZONE,
  }
  if (env.PROFILES === undefined || env.PROFILES === null || env.PROFILES === '')
    return { ok: true, profiles: [{ queue: LEGACY_QUEUE, secret: LEGACY_SECRET, pacing: defaults }], problems: [] }

  let list: unknown = env.PROFILES
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list)
    } catch {
      return { ok: false, error: 'PROFILES is not valid JSON: no profile published this round (publisher/README.md)' }
    }
  }
  if (!Array.isArray(list) || list.length === 0)
    return { ok: false, error: 'PROFILES is not a list of profiles: no profile published this round (publisher/README.md)' }

  const profiles: Profile[] = []
  const problems: ProfileProblem[] = []
  const ids = new Set<string>()
  const queues = new Set<string>()
  const secrets = new Set<string>()
  for (const [index, entry] of list.entries()) {
    const fields = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
    const id = text(fields.id)
    const queue = text(fields.queue)
    const secret = text(fields.secret)
    const skip = (why: string) => problems.push({ profile: id ?? `#${index + 1}`, message: `skipped: ${why}` })
    if (id === undefined) skip('it has no `id`')
    else if (queue === undefined || !NAME.test(queue)) skip('its `queue` is not the name of an R2 binding')
    else if (secret === undefined || !NAME.test(secret)) skip('its `secret` is not the name of a Worker secret')
    else if (ids.has(id)) skip(`another profile is already called ${id}`)
    else if (queues.has(queue)) skip(`another profile already uses the ${queue} bucket`)
    else if (secrets.has(secret)) skip(`another profile already uses the ${secret} secret`)
    else {
      ids.add(id)
      queues.add(queue)
      secrets.add(secret)
      const spacing = spacingOf(fields.spacingMinutes)
      if (spacing === null)
        problems.push({ profile: id, message: "`spacingMinutes` is not a number of minutes: the Worker's PUBLISH_SPACING_MINUTES is used" })
      profiles.push({
        id,
        queue,
        secret,
        pacing: {
          PUBLISH_SPACING_MINUTES: spacing ?? defaults.PUBLISH_SPACING_MINUTES,
          PUBLISH_QUIET_HOURS: typeof fields.quietHours === 'string' ? fields.quietHours : defaults.PUBLISH_QUIET_HOURS,
          PUBLISH_TIME_ZONE: text(fields.timeZone) ?? defaults.PUBLISH_TIME_ZONE,
        },
      })
    }
  }
  return { ok: true, profiles, problems }
}
