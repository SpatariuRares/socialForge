// The publisher Worker: the cron of wrangler.jsonc only, no HTTP route.
// "Now" is the cron's scheduled instant, not the wall clock: a late round
// handles what was due at its instant, and tests set that instant.
//
// One round per profile, in turn (src/profiles.ts): each profile has its own
// private bucket, token secret and pacing, and a failure in one never stops
// the next. Without the PROFILES var the Worker serves the one QUEUE bucket.
import type { QueueBucket } from './bucket'
import { graphClient, redact } from './graph'
import { pacingFromVars, type PacingVars } from './pacing'
import { profilesFromEnv, type Profile } from './profiles'
import { publishPosts } from './publish'
import { runRound, type PublishDue } from './round'
import { noTokenWarning, roundToken } from './token'

export type { PublishDue } from './round'

export interface Env extends PacingVars {
  /** The private bucket of the single legacy profile: manifest.json, published.json, containers.json, token.json, reports/. */
  QUEUE?: R2Bucket
  /** Worker secret of the legacy profile: seeds token.json when it is missing, never read again after. */
  INSTAGRAM_ACCESS_TOKEN?: string
  /** The profiles (README.md "Add a profile"); unset for the single legacy profile. */
  PROFILES?: unknown
  /** The bucket bindings and token secrets the profiles name. */
  [binding: string]: unknown
}

/** What the Worker reaches outside the bucket. */
export interface Dependencies {
  /** The network, for the Graph API. Tests pass their own. */
  fetch?: typeof fetch
  /** How a round waits between container status reads. Tests pass one that does not wait. */
  sleep?: (ms: number) => Promise<void>
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const log = (line: Record<string, unknown>) => console.log(JSON.stringify(line))

const isBucket = (value: unknown): value is QueueBucket =>
  typeof value === 'object' && value !== null && typeof (value as QueueBucket).get === 'function' && typeof (value as QueueBucket).put === 'function'

/** The Worker, with `publishDue` as its publishing port (image posts and carousels by default). */
export function createPublisher(publishDue?: PublishDue, deps: Dependencies = {}): ExportedHandler<Env> {
  // The Worker's fetch must be called unbound from its global, hence the wrapper.
  const fetcher: typeof fetch = deps.fetch ?? ((input, init) => fetch(input, init))
  const client = (token: string) => graphClient(token, fetcher)

  /** One profile's round. Throws only what the round itself could not record in the profile's bucket. */
  async function round(profile: Profile, env: Env, now: Date, known: Set<string>) {
    const bucket = env[profile.queue]
    if (!isBucket(bucket)) throw new Error(`no R2 binding called ${profile.queue}: add it to r2_buckets in wrangler.jsonc`)
    const seed = typeof env[profile.secret] === 'string' ? (env[profile.secret] as string) : undefined
    if (seed) known.add(seed)
    // Spacing and quiet hours: the profile's own, else the Worker's vars (src/pacing.ts).
    const publish = publishDue ?? publishPosts({ client, sleep: deps.sleep, pacing: pacingFromVars(profile.pacing) })
    const tokens = async (at: Date) => {
      const result = await roundToken(bucket, seed, at, client, profile.secret)
      if (result.token) known.add(result.token)
      return result
    }
    const report = await runRound(bucket, now, publish, tokens, noTokenWarning(profile.secret))
    // Logs hold counts only, never the token: ids and messages are in the report.
    log({
      ...(profile.id === undefined ? {} : { profile: profile.id }),
      at: report.at,
      error: report.error !== undefined,
      warnings: report.warnings?.length ?? 0,
      published: report.published.length,
      already: report.already.length,
      postponed: report.postponed.length,
      failed: report.failed.length,
    })
  }

  return {
    async scheduled(controller, env) {
      const now = new Date(controller.scheduledTime)
      const read = profilesFromEnv(env)
      if (!read.ok) return log({ at: now.toISOString(), error: true, message: read.error })
      for (const problem of read.problems) log({ profile: problem.profile, at: now.toISOString(), error: true, message: problem.message })

      for (const profile of read.profiles) {
        // Every token this profile's round has held, so none reaches the log.
        const known = new Set<string>()
        try {
          await round(profile, env, now, known)
        } catch (error) {
          // The single legacy profile fails the invocation, as it always did.
          if (profile.id === undefined) throw error
          let safe = message(error)
          for (const token of known) safe = redact(safe, token)
          log({ profile: profile.id, at: now.toISOString(), error: true, message: safe })
        }
      }
    },
  }
}

export default createPublisher()
