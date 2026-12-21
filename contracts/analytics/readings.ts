// The readings of one followed media, `analytics/readings/<media id>.json` in
// a profile's private bucket, and the rules that time them. The collector
// writes them; Studio reads them (and merges them into insights.json).
// Plain TypeScript, no imports outside this folder.
import { DEFAULT_SCHEDULE, isMediaId, isMoment, READING_SCHEDULES, type FollowFormat, FOLLOW_FORMATS } from './follow'

export const READINGS_VERSION = 1
export const READINGS_PREFIX = 'analytics/readings/'
export const readingsKey = (mediaId: string) => `${READINGS_PREFIX}${mediaId}.json`

/** The checkpoints of the default schedule, in days after the actual publication time (a follow list can name another, `READING_SCHEDULES`). */
export const CHECKPOINT_DAYS = READING_SCHEDULES[DEFAULT_SCHEDULE]

/**
 * The metrics asked for a carousel (media product type FEED), Instagram API
 * with Instagram Login. `profile_activity` needs a breakdown and is left out;
 * `impressions` is deprecated.
 */
export const FEED_METRICS = ['views', 'reach', 'saved', 'shares', 'likes', 'comments', 'total_interactions', 'follows', 'profile_visits'] as const

/**
 * The metrics asked for a reel (media product type REELS), Instagram API with
 * Instagram Login. `follows` and `profile_visits` are FEED and STORY only;
 * `crossposted_views` and `facebook_views` fail unless the reel was shared to
 * Facebook. Values are kept raw: Meta states no unit for
 * `ig_reels_avg_watch_time` and `ig_reels_video_view_total_time` (assumed
 * milliseconds, which the report's `avg_watch_s` divides by 1000) nor the
 * scale of `reels_skip_rate` (assumed 0-100, the report's `skip_pct` as is).
 */
export const REELS_METRICS = [
  'views', 'reach', 'saved', 'shares', 'likes', 'comments', 'total_interactions',
  'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time', 'reels_skip_rate',
] as const

/** The metrics asked for a followed media of `format`: one list per media product type, since a refused metric fails the whole call. */
export const METRICS: Record<FollowFormat, readonly string[]> = { carousel: FEED_METRICS, reel: REELS_METRICS }

const DAY_MS = 24 * 60 * 60 * 1000

/** The media's age at `at`, in days, cut (not rounded) to two decimals. */
export function ageDays(published: string, at: Date): number {
  return Math.floor(((at.getTime() - Date.parse(published)) / DAY_MS) * 100) / 100
}

/**
 * The checkpoint whose window holds `at`, or undefined. The window of day N
 * is [N, N + 1) days after the publication: Insights give only today's
 * totals, so a reading outside it is never labelled with the checkpoint.
 */
export function openCheckpoint(published: string, at: Date, days: readonly number[] = CHECKPOINT_DAYS): number | undefined {
  const age = (at.getTime() - Date.parse(published)) / DAY_MS
  return days.find((day) => age >= day && age < day + 1)
}

export interface Reading {
  /** When it was taken: an ISO 8601 UTC instant. */
  at: string
  /** The media's age then, in days. */
  age_days: number
  /** Instagram metric names and their lifetime values; null when Instagram had none. A real zero is 0. */
  metrics: Record<string, number | null>
}

export interface ReadingsFile {
  version: typeof READINGS_VERSION
  id: string
  format: FollowFormat
  published: string
  /** By checkpoint day (`"2"`, `"7"`, `"28"`); each written once, never replaced. */
  readings: Record<string, Reading>
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function readingProblem(day: string, reading: unknown): string | undefined {
  if (!/^[1-9][0-9]*$/.test(day)) return `checkpoint ${JSON.stringify(day)} is not a positive day`
  if (!isObject(reading)) return `reading ${day} is not an object`
  if (!isMoment(reading.at)) return `reading ${day} has no \`at\` moment`
  if (typeof reading.age_days !== 'number' || !Number.isFinite(reading.age_days)) return `reading ${day} has no \`age_days\``
  if (!isObject(reading.metrics)) return `reading ${day} has no \`metrics\` object`
  for (const [name, value] of Object.entries(reading.metrics))
    if (value !== null && (typeof value !== 'number' || !Number.isFinite(value))) return `metric ${name} of reading ${day} is neither a number nor null`
  return undefined
}

/** The readings file in `text`, or why it is refused. A refused file is never overwritten. */
export function readReadings(text: string): { ok: true; file: ReadingsFile } | { ok: false; reason: string } {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not valid JSON' }
  }
  if (!isObject(body)) return { ok: false, reason: 'not an object' }
  if (body.version !== READINGS_VERSION) return { ok: false, reason: `unknown version ${JSON.stringify(body.version)}` }
  if (!isMediaId(body.id)) return { ok: false, reason: '`id` is not a media id' }
  if (!FOLLOW_FORMATS.includes(body.format as FollowFormat)) return { ok: false, reason: '`format` is neither carousel nor reel' }
  if (!isMoment(body.published)) return { ok: false, reason: '`published` is not an ISO 8601 moment with its offset' }
  if (!isObject(body.readings)) return { ok: false, reason: '`readings` is not an object' }
  for (const [day, reading] of Object.entries(body.readings)) {
    const reason = readingProblem(day, reading)
    if (reason !== undefined) return { ok: false, reason }
  }
  return { ok: true, file: body as unknown as ReadingsFile }
}
