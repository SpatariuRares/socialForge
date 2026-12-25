/** What `GET /api/analytics` answers: the Instagram readings of the profile's posts (`server/analytics/`). */

export const ANALYTICS_FORMATS = ['reel', 'carousel', 'image'] as const
export type AnalyticsFormat = (typeof ANALYTICS_FORMATS)[number]

/** One entry of a post's `insights.json`, with its latest reading. */
export interface AnalyticsPost {
  /** The post folder, relative to the content folder. */
  path: string
  format: AnalyticsFormat
  permalink?: string
  /** ISO 8601 with its offset. */
  published?: string
  /** The first line of the caption that went out. */
  hook?: string
  /** The checkpoint days read so far, in order. */
  days: number[]
  /** The latest checkpoint day, the one `metrics` comes from. */
  day?: number
  /** When that reading was taken. */
  at?: string
  /** Instagram metric names and values; `null` when Instagram had none. */
  metrics: Record<string, number | null>
  /** Every reading's metrics by checkpoint day (`"2"`, `"7"`, `"28"`), so posts compare at the same age. */
  readings?: Record<string, Record<string, number | null>>
}

export interface AnalyticsProblem {
  path: string
  reason: string
}

export interface AnalyticsData {
  configured: boolean
  /** Why there is nothing to read, when not configured. */
  reason?: string
  posts: AnalyticsPost[]
  problems: AnalyticsProblem[]
}
