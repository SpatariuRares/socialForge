// The publisher Worker: the cron of wrangler.jsonc only, no HTTP route.
// "Now" is the cron's scheduled instant, not the wall clock: a late round
// handles what was due at its instant, and tests set that instant.
import { publishNothing, runRound, type PublishDue } from './round'

export type { PublishDue } from './round'

export interface Env {
  /** The private bucket: manifest.json, published.json, containers.json, token.json, reports/. */
  QUEUE: R2Bucket
}

/** The Worker, with `publishDue` as its publishing port. */
export function createPublisher(publishDue: PublishDue = publishNothing): ExportedHandler<Env> {
  return {
    async scheduled(controller, env) {
      const report = await runRound(env.QUEUE, new Date(controller.scheduledTime), publishDue)
      // Logs hold counts only: ids and messages are in the report.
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
