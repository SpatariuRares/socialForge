/**
 * Calendar data exchanged between the Studio server and the web app
 * (the body of `GET /api/calendar`).
 */

/** The formats a post can be published in (the ReelForge contract). */
export const FORMATS = ['reel', 'carousel', 'image'] as const
export type Format = (typeof FORMATS)[number]

/**
 * The release state of a content. `planned` comes from a project's dated
 * scheduled folders, `queued` from the publishing queue; the other states of
 * the spec come with their sources.
 */
export type ReleaseState = 'published' | 'planned' | 'queued'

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
  /** The Instagram permalink of a recorded post: `url` of publication.json. */
  permalink?: string
  /** True for a media found only on Instagram, matching no known post. */
  offPlan?: true
  /** The published media, when a source links the content to it. */
  published?: { media: string; permalink?: string }
  /** The post's themes, from the ideas file. Absent when it has none. */
  themes?: string[]
}

/**
 * Two posts sharing a theme fewer days apart than the threshold
 * (`STUDIO_SAME_THEME_DAYS`).
 */
export interface SameThemePair {
  theme: string
  /** The ids of the two contents, the earlier first. */
  posts: [string, string]
  /** Days between the two dates. */
  days: number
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
  /** Present when the server computes signals (see `server/signals/`). */
  signals?: CalendarSignals
}

/** A day from today to the last scheduled day with fewer posts than the target. */
export interface EmptyDay {
  /** ISO date, `YYYY-MM-DD`. */
  date: string
  /** The posts the day holds, below the target. */
  count: number
}

/** The reels of one Monday-to-Sunday week. Weeks without reels are left out. */
export interface WeekReels {
  /** ISO date of the week's Monday. */
  week: string
  reels: number
}

/**
 * Planning signals computed on the posts of the calendar, whatever their
 * source. They are indicators: none of them is an error.
 */
export interface CalendarSignals {
  /** The target of posts per day the empty days are measured against. */
  postsPerDay: number
  emptyDays: EmptyDay[]
  /** The soft target of reels per week. */
  reelQuota: number
  weeklyReels: WeekReels[]
  /** The same-theme signal, present when an ideas file is configured. */
  sameTheme?: SameThemePair[]
}
