// One profile's run: the followed carousels whose checkpoint window is open
// now, read once each and stored one by one, so a run stopped halfway loses
// nothing it already stored and the next run takes only what is still open.
import { FOLLOW_KEY, READING_SCHEDULES, readFollow, type FollowedPost } from '../../../../contracts/analytics/follow'
import {
  ageDays,
  FEED_METRICS,
  openCheckpoint,
  READINGS_VERSION,
  readingsKey,
  readReadings,
  type Reading,
  type ReadingsFile,
} from '../../../../contracts/analytics/readings'
import { readText, type AnalyticsBucket } from './bucket'
import { InsightsError, type InsightsClient, type MetricValues } from './graph'
import { readToken } from './token'

export interface RunSummary {
  /** Entries of the follow list. */
  followed: number
  /** Readings taken and stored this run. */
  read: number
  /** Due checkpoints already stored by an earlier run in the same window. */
  already: number
  /** Due checkpoints Instagram had no data for yet: tried again in a later run of the window. */
  empty: number
  /** Due checkpoints that failed (their message is in `problems`). */
  failed: number
  /** What stopped the run or a media, never with the token. */
  problems: string[]
}

/** A metric Meta refuses for the media's product type, named in its code 100 message. */
function refusedMetric(error: unknown, asked: readonly string[]): string | undefined {
  if (!(error instanceof InsightsError) || error.code !== 100) return undefined
  const name = /does not support the (\w+) metric/.exec(error.message)?.[1]
  return name !== undefined && asked.includes(name) ? name : undefined
}

/** The values of `metrics`; a metric Meta refuses for this media is dropped (it stays null) and the call is made again. */
async function readMetrics(client: InsightsClient, id: string, metrics: readonly string[]): Promise<MetricValues> {
  let asked = [...metrics]
  for (;;) {
    try {
      return await client.media(id, asked)
    } catch (error) {
      const refused = refusedMetric(error, asked)
      if (refused === undefined || asked.length === 1) throw error
      asked = asked.filter((name) => name !== refused)
    }
  }
}

export async function collectProfile(bucket: AnalyticsBucket, now: Date, client: (token: string) => InsightsClient): Promise<RunSummary & { token?: string }> {
  const summary: RunSummary = { followed: 0, read: 0, already: 0, empty: 0, failed: 0, problems: [] }
  const followText = await readText(bucket, FOLLOW_KEY)
  if (followText === null) return summary
  const follow = readFollow(followText)
  if (!follow.ok) return { ...summary, problems: [`${FOLLOW_KEY} is refused: ${follow.reason}`] }
  summary.followed = follow.posts.length
  for (const { index, reason } of follow.skipped) summary.problems.push(`${FOLLOW_KEY} entry ${index + 1} skipped: ${reason}`)

  // The checkpoints of the project's schedule: a day both schedules share is one reading, stored once.
  const days = READING_SCHEDULES[follow.schedule]
  // Reels are read from #71 on; a carousel is read only inside a checkpoint window.
  const due = follow.posts.flatMap((post) => {
    const day = post.format === 'carousel' ? openCheckpoint(post.published, now, days) : undefined
    return day === undefined ? [] : [{ post, day }]
  })
  if (due.length === 0) return summary

  const token = await readToken(bucket, now)
  if (!token.ok) return { ...summary, problems: [...summary.problems, token.problem] }
  const insights = client(token.token)
  for (const { post, day } of due) {
    try {
      const outcome = await readCheckpoint(bucket, insights, post, day, now)
      summary[outcome]++
    } catch (error) {
      summary.failed++
      summary.problems.push(`media ${post.id} day ${day}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return { ...summary, token: token.token }
}

async function readCheckpoint(bucket: AnalyticsBucket, client: InsightsClient, post: FollowedPost, day: number, now: Date): Promise<'read' | 'already' | 'empty'> {
  const key = readingsKey(post.id)
  const text = await readText(bucket, key)
  let file: ReadingsFile = { version: READINGS_VERSION, id: post.id, format: post.format, published: post.published, readings: {} }
  if (text !== null) {
    const stored = readReadings(text)
    // A file the collector cannot read is never overwritten: its readings would be lost.
    if (!stored.ok) throw new Error(`${key} is refused (${stored.reason}): it is left as it is`)
    file = stored.file
  }
  if (file.readings[String(day)] !== undefined) return 'already'

  const values = await readMetrics(client, post.id, FEED_METRICS)
  const metrics = Object.fromEntries(FEED_METRICS.map((name) => [name, values[name] ?? null]))
  // Meta answers an empty set while it has no data yet (up to 48 hours): try again later in the window.
  if (Object.values(metrics).every((value) => value === null)) return 'empty'
  const reading: Reading = { at: now.toISOString(), age_days: ageDays(post.published, now), metrics }
  const next: ReadingsFile = { ...file, readings: { ...file.readings, [String(day)]: reading } }
  await bucket.put(key, `${JSON.stringify(next, null, 2)}\n`, { httpMetadata: { contentType: 'application/json' } })
  return 'read'
}
