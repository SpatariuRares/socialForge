/**
 * Calendar data exchanged between the Studio server and the web app
 * (the body of `GET /api/calendar`).
 */

/** The formats a post can be published in (the ReelForge contract). */
export const FORMATS = ['reel', 'carousel', 'image'] as const
export type Format = (typeof FORMATS)[number]

/**
 * The release state of a content. `planned` comes from a project's dated
 * scheduled folders; the other states of the spec come with their sources.
 */
export type ReleaseState = 'published' | 'planned'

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
  state: ReleaseState
}

/** Something a source could not read, reported instead of guessed. */
export interface CalendarProblem {
  /** The source that found it, e.g. `dated-folders`. */
  source: string
  /** The folder or file concerned, as the configuration names it. */
  path: string
  message: string
}

export interface CalendarData {
  posts: CalendarPost[]
  problems?: CalendarProblem[]
}
