/**
 * Calendar data exchanged between the Studio server and the web app
 * (the body of `GET /api/calendar`).
 */

/** The formats a post can be published in (the ReelForge contract). */
export const FORMATS = ['reel', 'carousel', 'image'] as const
export type Format = (typeof FORMATS)[number]

/**
 * The release state of a content. The other states of the spec (planned,
 * ...) come with their sources.
 */
export type ReleaseState = 'published' | 'queued'

/**
 * One content on the calendar. A post published in several formats gives one
 * content per format.
 */
export interface CalendarPost {
  /** Unique on the calendar: `<cf>#<kind>`. */
  id: string
  /** The post folder, relative to the content folder: `<state folder>/<post id>`. */
  cf: string
  name: string
  kind: Format
  /** ISO date, `YYYY-MM-DD`. */
  date: string
  /** Local time of day, `HH:MM`, when the source knows it (the queue `at`). */
  time?: string
  state: ReleaseState
  /** The published media, when a source links the content to it. */
  published?: { media: string; permalink?: string }
}

export interface CalendarData {
  posts: CalendarPost[]
}
