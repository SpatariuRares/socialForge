/**
 * Calendar data exchanged between the Studio server and the web app
 * (the body of `GET /api/calendar`).
 */

/** The formats a post can be published in (the ReelForge contract). */
export const FORMATS = ['reel', 'carousel', 'image'] as const
export type Format = (typeof FORMATS)[number]

/**
 * The release state of a content. Only `published` exists so far: the other
 * states of the spec (queued, planned, ...) come with their sources.
 */
export type ReleaseState = 'published'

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
  /** The Instagram permalink: `url` of publication.json, or of the media. */
  permalink?: string
  /** The Instagram media id, when the Instagram source found the media. */
  media?: string
  /** True for a media found only on Instagram, matching no known post. */
  offPlan?: true
}

export interface CalendarData {
  posts: CalendarPost[]
}
