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
 * The source that gave a content its date, in precedence order: when a post
 * appears in several sources, the first available date wins.
 * - `publication`: `date` of the post's `publication.json`;
 * - `instagram`: the media timestamp, for an off-plan post;
 * - `queue`: `at` of the publishing queue item;
 * - `folder`: the `YYYY-MM-DD` prefix of a scheduled folder name.
 */
export const DATE_SOURCES = ['publication', 'instagram', 'queue', 'folder'] as const
export type DateSource = (typeof DATE_SOURCES)[number]

/**
 * One content on the calendar. A post published in several formats gives one
 * content per format.
 */
export interface CalendarPost {
  /** Unique on the calendar: `<cf>#<kind>`. */
  id: string
  /**
   * The post folder, relative to the folder it comes from: `<state folder>/<post id>`
   * in the content folder, `<scheduled folder>/<post id>` for a scheduled folder.
   * Never an absolute path.
   */
  cf: string
  name: string
  kind: Format
  /** ISO date, `YYYY-MM-DD`. */
  date: string
  /** Local time of day, `HH:MM`, when the source knows it (the queue `at`). */
  time?: string
  state: ReleaseState
  /** The source that gave `date` (and `time`). */
  dateSource?: DateSource
  /**
   * The same content as other sources read it, when they lost the date
   * precedence to this one: their source and post folder.
   */
  alsoIn?: { dateSource: DateSource; cf: string }[]
  /** The Instagram permalink of a recorded post: `url` of publication.json. */
  permalink?: string
  /** True for a media found only on Instagram, matching no known post. */
  offPlan?: true
  /** The published media, when a source links the content to it. */
  published?: { media: string; permalink?: string }
  /** The post's themes, from the ideas file. Absent when it has none. */
  themes?: string[]
  /** The hook of the post, from its copy.json. */
  hook?: string
  /** The first line of the caption, from copy.json or caption.txt. */
  caption?: string
  /** The URL of the post's preview image (`/api/preview?id=<id>`), when the renders folder holds one. */
  preview?: string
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
  /** Undated posts that could fill each empty day (see `server/candidates/`). */
  candidates?: DayCandidates[]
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

/** Where a candidate was found: a ReelForge Post brief, a Batch plan, or a post folder alone. */
export type CandidateOrigin = 'brief' | 'plan' | 'folder'

/**
 * A post without a date that could fill an empty day. Studio only lists it:
 * it never moves, renames or writes anything.
 */
export interface Candidate {
  /** The post id (its folder name, or the id of its brief or plan entry). */
  id: string
  name: string
  origin: CandidateOrigin
  /** The post folder, relative to the content folder, when one exists. */
  cf?: string
  /** The contract state of that folder. */
  state?: 'drafts' | 'approved'
  /** From the brief or plan, else the `formats` of copy.json. */
  formats?: Format[]
  hook?: string
  /** The brief's `status`, when the candidate has a Post brief. */
  briefStatus?: 'ready' | 'in-progress'
  /** The briefs not done yet that block it. */
  blockedBy?: string[]
  /** The Batch plan it comes from, relative to the renders folder. */
  plan?: string
}

/** The candidates listed for one empty day. */
export interface DayCandidates {
  /** ISO date, `YYYY-MM-DD`. */
  date: string
  candidates: Candidate[]
}
