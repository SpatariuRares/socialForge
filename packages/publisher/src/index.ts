// The publisher Worker: the cron of wrangler.jsonc only, no HTTP route.
// "Now" is the cron's scheduled instant, not the wall clock: a late round
// handles what was due at its instant, and tests set that instant.
import { graphClient } from './graph'
import { pacingFromVars, type PacingVars } from './pacing'
import { publishPosts } from './publish'
import { runRound, type PublishDue } from './round'
import { roundToken } from './token'

export type { PublishDue } from './round'

export interface Env extends PacingVars {
  /** The private bucket: manifest.json, published.json, containers.json, token.json, reports/. */
  QUEUE: R2Bucket
  /** Worker secret: seeds token.json when it is missing, never read again after. */
  INSTAGRAM_ACCESS_TOKEN?: string
}

/** What the Worker reaches outside the bucket. */
export interface Dependencies {
  /** The network, for the Graph API. Tests pass their own. */
  fetch?: typeof fetch
  /** How a round waits between container status reads. Tests pass one that does not wait. */
  sleep?: (ms: number) => Promise<void>
}

/** The Worker, with `publishDue` as its publishing port (image posts and carousels by default). */
export function createPublisher(publishDue?: PublishDue, deps: Dependencies = {}): ExportedHandler<Env> {
  // The Worker's fetch must be called unbound from its global, hence the wrapper.
  const fetcher: typeof fetch = deps.fetch ?? ((input, init) => fetch(input, init))
  return {
    async scheduled(controller, env) {
      // Spacing and quiet hours come from the vars of wrangler.jsonc (src/pacing.ts).
      const publish =
        publishDue ?? publishPosts({ client: (token) => graphClient(token, fetcher), sleep: deps.sleep, pacing: pacingFromVars(env) })
      const tokens = (now: Date) =>
        roundToken(env.QUEUE, env.INSTAGRAM_ACCESS_TOKEN, now, (token) => graphClient(token, fetcher))
      const report = await runRound(env.QUEUE, new Date(controller.scheduledTime), publish, tokens)
      // Logs hold counts only, never the token: ids and messages are in the report.
      console.log(
        JSON.stringify({
          at: report.at,
          error: report.error !== undefined,
          warnings: report.warnings?.length ?? 0,
          published: report.published.length,
          already: report.already.length,
          postponed: report.postponed.length,
          failed: report.failed.length,
        }),
      )
    },
  }
}

export default createPublisher()
