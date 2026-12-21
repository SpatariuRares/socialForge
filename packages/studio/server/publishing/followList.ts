/**
 * The follow list the analytics collector reads, `analytics/follow.json` in
 * the profile's private bucket (contracts/analytics). Studio is its only
 * writer: it builds it from the resolved `carousel` and `reel` entries of the
 * posts' `insights.json` and writes it only when it changes.
 *
 * Every write is conditional, like the manifest's: `If-Match` with the ETag
 * Studio read, or `If-None-Match: *` when there is none yet. A refused or
 * failed write changes nothing and is tried again at the next load.
 */
import { DEFAULT_SCHEDULE, FOLLOW_KEY, followProblem, followText, isReadingSchedule, type FollowedPost, type ReadingSchedule } from '../../../../contracts/analytics/follow'
import { r2Client } from './scheduling/r2Client'
import type { R2Config, R2StoreOptions } from './scheduling/r2Store'

/** Writes the follow list; throws, with a message free of credentials, when it cannot. */
export type FollowWriter = (posts: FollowedPost[]) => Promise<void>

/** Where the follow list is, as a problem of the calendar names it. */
export const followPath = (config: R2Config) => `${config.privateBucket}/${FOLLOW_KEY}`

/** The entries of one post's `insights.json` the collector can follow. */
export function followedEntries(post: string, insights: Record<string, unknown>): FollowedPost[] {
  const posts: FollowedPost[] = []
  for (const format of ['carousel', 'reel'] as const) {
    const entry = insights[format]
    if (typeof entry !== 'object' || entry === null) continue
    const { id, published } = entry as Record<string, unknown>
    const candidate = { post, format, id, published }
    if (followProblem(candidate) === undefined) posts.push(candidate as FollowedPost)
  }
  return posts
}

/**
 * `STUDIO_READING_SCHEDULE`: when the collector reads the followed posts,
 * `2-7-28` (the default) or `1-3-7` (24 hours, 72 hours and 7 days). Throws
 * on another value.
 */
export function readingScheduleFromEnv(env: NodeJS.ProcessEnv): ReadingSchedule {
  const value = env.STUDIO_READING_SCHEDULE?.trim()
  if (!value) return DEFAULT_SCHEDULE
  if (!isReadingSchedule(value)) throw new Error(`STUDIO_READING_SCHEDULE: "${value}" is neither 2-7-28 nor 1-3-7`)
  return value
}

/** The follow list's writer; it names `schedule`, the project's reading schedule, in the list. */
export function r2FollowWriter(config: R2Config, options: R2StoreOptions = {}, schedule: ReadingSchedule = DEFAULT_SCHEDULE): FollowWriter {
  const r2 = r2Client(config, options)
  /** The text last read or written, with its ETag: an unchanged list is not read or written again. */
  let known: { text: string; etag: string } | undefined

  return async (posts) => {
    const text = followText(posts, schedule)
    if (known?.text === text) return
    const current = known ?? (await r2.get('private', FOLLOW_KEY))
    if (current?.text === text) {
      known = current
      return
    }
    // Nothing to follow and no list yet: no file is created for nothing.
    if (current === undefined && posts.length === 0) return
    const condition: Record<string, string> = current === undefined ? { 'If-None-Match': '*' } : { 'If-Match': current.etag }
    const response = await r2.request('private', FOLLOW_KEY, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...condition },
      body: new TextEncoder().encode(text),
    })
    if (!response.ok) {
      // What Studio knew may be stale (another Studio wrote it): read it again next time.
      known = undefined
      throw await r2.failure(response, 'PUT', 'private', FOLLOW_KEY)
    }
    await response.body?.cancel()
    const etag = response.headers.get('etag')
    known = etag ? { text, etag: etag.replace(/^W\//, '') } : undefined
  }
}
