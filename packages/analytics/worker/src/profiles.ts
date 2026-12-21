// The Instagram profiles the collector serves, from the PROFILES var of
// wrangler.jsonc: the same list as the publisher's, of which the collector
// reads only `id` and `queue` (it has no secret: it never seeds the token).
// Without PROFILES it serves the one QUEUE bucket.

export interface Profile {
  /** The profile's name in logs; undefined for the single legacy profile. */
  id?: string
  /** The name of the R2 binding of the profile's private bucket. */
  queue: string
}

export type ProfilesRead = { ok: true; profiles: Profile[]; problems: { profile: string; message: string }[] } | { ok: false; error: string }

export const LEGACY_QUEUE = 'QUEUE'
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)

export function profilesFromEnv(env: { PROFILES?: unknown }): ProfilesRead {
  if (env.PROFILES === undefined || env.PROFILES === null || env.PROFILES === '') return { ok: true, profiles: [{ queue: LEGACY_QUEUE }], problems: [] }
  let list: unknown = env.PROFILES
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list)
    } catch {
      return { ok: false, error: 'PROFILES is not valid JSON: no profile read this run (analytics/README.md)' }
    }
  }
  if (!Array.isArray(list) || list.length === 0) return { ok: false, error: 'PROFILES is not a list of profiles: no profile read this run (analytics/README.md)' }
  const profiles: Profile[] = []
  const problems: { profile: string; message: string }[] = []
  const ids = new Set<string>()
  const queues = new Set<string>()
  for (const [index, entry] of list.entries()) {
    const fields = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
    const id = text(fields.id)
    const queue = text(fields.queue)
    const skip = (why: string) => problems.push({ profile: id ?? `#${index + 1}`, message: `skipped: ${why}` })
    if (id === undefined) skip('it has no `id`')
    else if (queue === undefined || !NAME.test(queue)) skip('its `queue` is not the name of an R2 binding')
    else if (ids.has(id)) skip(`another profile is already called ${id}`)
    else if (queues.has(queue)) skip(`another profile already uses the ${queue} bucket`)
    else {
      ids.add(id)
      queues.add(queue)
      profiles.push({ id, queue })
    }
  }
  return { ok: true, profiles, problems }
}
