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
