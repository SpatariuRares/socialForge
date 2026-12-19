// One cron round: read the queue, pick the items due, hand them to publishing,
// write the report.
import { readText, type QueueBucket } from './bucket'
import { parseManifest, type QueueItem } from './manifest'
import { parseOutcomes } from './outcomes'
import { isEmpty, reportKey, type Report, type RoundOutcome } from './report'

/** What publishing knows about the round it runs in. */
export interface RoundContext {
  /** The round's instant: "now" for every decision of the round. */
  now: Date
}

/**
 * The publishing port: given the due items in order of `at`, publish what it
 * can and say what happened to each. Filled in by later tickets.
 */
export type PublishDue = (due: QueueItem[], round: RoundContext) => Promise<RoundOutcome>

/** Publishes nothing: the skeleton's port until publishing exists. */
export const publishNothing: PublishDue = async () => ({
  published: [],
  already: [],
  postponed: [],
  failed: [],
})

/** The items with `at` <= now and no outcome, in order of `at` (manifest order on ties). */
export function dueItems(items: QueueItem[], published: Set<string>, now: Date): QueueItem[] {
  return items
    .map((item) => ({ item, at: Date.parse(item.at) }))
    .filter(({ item, at }) => at <= now.getTime() && !published.has(item.id))
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item)
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Run one round at `now` and return its report, written to the bucket unless empty. */
export async function runRound(bucket: QueueBucket, now: Date, publishDue: PublishDue): Promise<Report> {
  const report: Report = {
    version: 1,
    at: now.toISOString(),
    published: [],
    already: [],
    postponed: [],
    failed: [],
  }
  const warnings: string[] = []

  try {
    const text = await readText(bucket, 'manifest.json')
    // No manifest yet: nothing has been queued.
    const manifest = text === null ? { ok: true as const, items: [], warnings: [] } : parseManifest(text)
    if (!manifest.ok) {
      report.error = manifest.error
    } else {
      warnings.push(...manifest.warnings)
      // Without readable outcomes, items already out would look due again: publish nothing.
      const outcomes = parseOutcomes(await readText(bucket, 'published.json'))
      const due = outcomes.ok ? dueItems(manifest.items, outcomes.ids, now) : []
      if (!outcomes.ok) report.error = outcomes.error
      if (due.length > 0) {
        const done = await publishDue(due, { now })
        report.published = done.published
        report.already = done.already
        report.postponed = done.postponed
        report.failed = done.failed
        warnings.push(...(done.warnings ?? []))
      }
    }
  } catch (error) {
    report.error = `the round stopped: ${message(error)}`
  }

  if (warnings.length > 0) report.warnings = warnings
  if (!isEmpty(report))
    await bucket.put(reportKey(report.at), JSON.stringify(report, null, 2), {
      httpMetadata: { contentType: 'application/json' },
    })
  return report
}
