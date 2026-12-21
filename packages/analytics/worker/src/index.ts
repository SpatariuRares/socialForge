// The collector Worker: the hourly cron of wrangler.jsonc only, no HTTP route.
// "Now" is the cron's scheduled instant, not the wall clock, so tests set it.
//
// For each profile (src/profiles.ts), in turn: the follow list Studio writes
// (analytics/follow.json), the publisher's token.json read only, and one
// reading per open checkpoint stored in analytics/readings/<media id>.json.
// A failure in one profile never stops the next; logs hold counts and
// redacted messages, never the token.
import type { AnalyticsBucket } from './bucket'
import { collectProfile } from './collect'
import { insightsClient, redact } from './graph'
import { profilesFromEnv } from './profiles'

export interface Env {
  /** The private bucket of the single legacy profile (the publisher's QUEUE bucket). */
  QUEUE?: R2Bucket
  /** The profiles (README.md "Collector"); unset for the single legacy profile. */
  PROFILES?: unknown
  /** The bucket bindings the profiles name. */
  [binding: string]: unknown
}

export interface Dependencies {
  /** The network, for the Insights API. Tests pass their own. */
  fetch?: typeof fetch
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const log = (line: Record<string, unknown>) => console.log(JSON.stringify(line))

const isBucket = (value: unknown): value is AnalyticsBucket =>
  typeof value === 'object' && value !== null && typeof (value as AnalyticsBucket).get === 'function' && typeof (value as AnalyticsBucket).put === 'function'

export function createCollector(deps: Dependencies = {}): ExportedHandler<Env> {
  // The Worker's fetch must be called unbound from its global, hence the wrapper.
  const fetcher: typeof fetch = deps.fetch ?? ((input, init) => fetch(input, init))

  return {
    async scheduled(controller, env) {
      const now = new Date(controller.scheduledTime)
      const at = now.toISOString()
      const read = profilesFromEnv(env)
      if (!read.ok) return log({ at, error: true, message: read.error })
      for (const problem of read.problems) log({ profile: problem.profile, at, error: true, message: problem.message })

      for (const profile of read.profiles) {
        const name = profile.id === undefined ? {} : { profile: profile.id }
        // Every token this profile's run has held, so none reaches the log.
        const known: string[] = []
        const safe = (text: string) => known.reduce((result, token) => redact(result, token), text)
        try {
          const bucket = env[profile.queue]
          if (!isBucket(bucket)) throw new Error(`no R2 binding called ${profile.queue}: add it to r2_buckets in wrangler.jsonc`)
          const { token: _token, problems, ...counts } = await collectProfile(bucket, now, (token) => {
            known.push(token)
            return insightsClient(token, fetcher)
          })
          log({ ...name, at, ...counts, error: problems.length > 0, ...(problems.length > 0 && { problems: problems.map(safe) }) })
        } catch (error) {
          log({ ...name, at, error: true, message: safe(message(error)) })
        }
      }
    },
  }
}

export default createCollector()
