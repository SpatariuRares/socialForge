/**
 * The follow list the analytics collector reads, `analytics/follow.json` in
 * the profile's private bucket (contracts/analytics). Studio is its only
 * writer: it builds it from the `carousel` and `reel` entries of the
 * recorded posts' `insights.json` that name a media of the account, and
 * writes it only when it changes. Each entry is timed from that media's
 * timestamp, the actual publication time, never from a `published` written
 * by hand. It is a step of the calendar, after media resolution, so a
 * publication is followed at the first load after its record (the recorder
 * runs that load as soon as it records one, `recordPost.ts`).
 *
 * Every write is conditional, like the manifest's: `If-Match` with the ETag
 * Studio read, or `If-None-Match: *` when there is none yet. A refused or
 * failed write changes nothing and is tried again at the next load.
 */
import { join } from 'node:path'
import { DEFAULT_SCHEDULE, FOLLOW_FORMATS, FOLLOW_KEY, followProblem, followText, isObject, type FollowedPost, type ReadingSchedule } from '../../../../contracts/analytics/follow'
import type { CalendarData } from '../../shared/calendar'
import type { CalendarSource } from './calendar'
import { readInsights, recordedPosts } from './insightsFile'
import { r2Client } from './scheduling/r2Client'
import type { R2Config, R2StoreOptions } from './scheduling/r2Store'
import { formatOf, toIso, type InstagramMedia, type MediaRead } from './sources/instagram'

/** Writes the follow list; throws, with a message free of credentials, when it cannot. */
export type FollowWriter = (posts: FollowedPost[]) => Promise<void>

/** Where the follow list is, as a problem of the calendar names it. */
export const followPath = (config: R2Config) => `${config.privateBucket}/${FOLLOW_KEY}`

/** The entries of one post's `insights.json` the collector can follow: each names a media of the account, of its format, and takes its time. */
export function followedEntries(post: string, insights: Record<string, unknown>, media: InstagramMedia[]): FollowedPost[] {
  const posts: FollowedPost[] = []
  for (const format of FOLLOW_FORMATS) {
    const entry = insights[format]
    if (!isObject(entry)) continue
    const item = media.find((candidate) => candidate.id === entry.id && formatOf(candidate) === format)
    if (item === undefined) continue
    const candidate = { post, format, id: item.id, published: toIso(item.timestamp) }
    if (followProblem(candidate) === undefined) posts.push(candidate)
  }
  return posts
}

/**
 * The off-plan posts of the calendar the collector can follow: published on
 * Instagram outside Studio, with no post folder. Each is named by its
 * calendar folder (`instagram/<media id>`) and timed from its media.
 */
export function offPlanEntries(data: CalendarData, media: InstagramMedia[]): FollowedPost[] {
  const posts: FollowedPost[] = []
  for (const post of data.posts) {
    if (!post.offPlan || post.published === undefined) continue
    const format = FOLLOW_FORMATS.find((candidate) => candidate === post.kind)
    if (format === undefined) continue
    const item = media.find((candidate) => candidate.id === post.published?.media && formatOf(candidate) === format)
    if (item === undefined) continue
    const candidate = { post: post.cf, format, id: item.id, published: toIso(item.timestamp) }
    if (followProblem(candidate) === undefined) posts.push(candidate)
  }
  return posts
}

/** Where the follow list is written, and how. */
export interface FollowList {
  write: FollowWriter
  path: string
}

/** The calendar, once the follow list holds its recorded posts; a failed write is a problem of the calendar. */
export function withFollowList(source: CalendarSource, options: { media: MediaRead; contentDir: string; follow: FollowList }): CalendarSource {
  let last: Promise<unknown> = Promise.resolve()
  // Two loads at once never write the list together.
  const serially = <T>(work: () => Promise<T>): Promise<T> => {
    const run = last.then(work, work)
    last = run.catch(() => undefined)
    return run
  }

  return async () => {
    const data = await source()
    const media = await options.media()
    // Without the media, nothing is verified: the list stays as it is.
    if (!Array.isArray(media)) return data
    const followed: FollowedPost[] = []
    for (const postPath of recordedPosts(data).keys()) {
      const read = await readInsights(join(options.contentDir, postPath))
      if (read.ok) followed.push(...followedEntries(postPath, read.insights, media))
    }
    // A media already followed through its post folder is not followed twice.
    const ids = new Set(followed.map((post) => post.id))
    followed.push(...offPlanEntries(data, media).filter((post) => !ids.has(post.id)))
    try {
      await serially(() => options.follow.write(followed))
      return data
    } catch (error) {
      const problem = { source: 'analytics', path: options.follow.path, message: `the follow list of the Insights collector was not written: ${(error as Error).message}` }
      return { ...data, problems: [...(data.problems ?? []), problem] }
    }
  }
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
