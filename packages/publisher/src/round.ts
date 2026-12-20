// One cron round: read the queue, pick the items due, hand them to publishing,
// write the report.
import { readText, type QueueBucket } from './bucket'
import { parseContainers, withContainer, type ContainersRead, type PendingContainer } from './containers'
import { parseManifest, type QueueItem } from './manifest'
import { parseOutcomes, withOutcome } from './outcomes'
import { NO_TOKEN, type RoundToken } from './token'
import { isEmpty, reportKey, type Outcome, type Report, type RoundOutcome } from './report'

/** What publishing knows about the round it runs in. */
export interface RoundContext {
  /** The round's instant: "now" for every decision of the round. */
  now: Date
  /** The Instagram token of the round, null when there is none (the report says why). */
  token: string | null
  /** The media ids published.json already holds, for any item. */
  recorded: ReadonlySet<string>
  /**
   * Write `outcome` to published.json at once, before the next item. Throws
   * when it cannot: publishing must stop, or the item would be published again.
   */
  record(outcome: Outcome): Promise<void>
  /** containers.json, read when publishing first asks (only reels need it). */
  containers(): Promise<ContainersRead>
  /**
   * Write the container of item `id` to containers.json at once, or drop it
   * when `entry` is undefined. Throws when it cannot, and never overwrites an
   * unreadable file.
   */
  keep(id: string, entry: PendingContainer | undefined): Promise<void>
}

/** Where a round gets its token: token.json, seeded and refreshed (src/token.ts). */
export type TokenSource = (now: Date) => Promise<RoundToken>

/** No token: for rounds that never reach Instagram. */
export const noToken: TokenSource = async () => ({ token: null, warnings: [] })

/**
 * The publishing port: given the due items in order of `at`, publish what it
 * can and say what happened to each, recording each outcome as soon as it has
 * one. Image posts, carousels and reels: src/publish.ts.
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
export async function runRound(
  bucket: QueueBucket,
  now: Date,
  publishDue: PublishDue,
  tokenSource: TokenSource = noToken,
  noTokenWarning: string = NO_TOKEN,
): Promise<Report> {
  const report: Report = {
    version: 1,
    at: now.toISOString(),
    published: [],
    already: [],
    postponed: [],
    failed: [],
  }
  const warnings: string[] = []

  // Every round, even one with nothing due, so the token is refreshed in time.
  // A token problem is a warning: it never stops the round.
  let token: RoundToken
  try {
    token = await tokenSource(now)
  } catch (error) {
    token = { token: null, warnings: [`the token could not be read: ${message(error)}`] }
  }
  warnings.push(...token.warnings)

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
        // Before setup, rounds with nothing due stay silent; the warning comes with the first due item.
        if (token.token === null && token.warnings.length === 0) warnings.push(noTokenWarning)
        const recorded = new Set(outcomes.ok ? Object.values(outcomes.items).map((outcome) => outcome.media) : [])
        const record = async (outcome: Outcome) => {
          const text = withOutcome(await readText(bucket, 'published.json'), outcome)
          await bucket.put('published.json', text, { httpMetadata: { contentType: 'application/json' } })
          recorded.add(outcome.media)
        }
        let containers: Promise<ContainersRead> | undefined
        const readContainers = () => (containers ??= readText(bucket, 'containers.json').then(parseContainers))
        const keep = async (id: string, entry: PendingContainer | undefined) => {
          const text = withContainer(await readText(bucket, 'containers.json'), id, entry)
          await bucket.put('containers.json', text, { httpMetadata: { contentType: 'application/json' } })
        }
        const done = await publishDue(due, { now, token: token.token, recorded, record, containers: readContainers, keep })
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
