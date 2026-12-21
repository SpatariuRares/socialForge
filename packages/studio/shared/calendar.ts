/**
 * Calendar data exchanged between the Studio server and the web app
 * (the body of `GET /api/calendar`).
 */
import type { PublishingOptions } from './publishingOptions'
import type { CandidateOffers, PostOffers } from './postOffers'

/** The formats a post can be published in (the ReelForge contract). */
export const FORMATS = ['reel', 'carousel', 'image'] as const
export type Format = (typeof FORMATS)[number]

/**
 * The release state of a content. `planned` comes from a project's dated
 * scheduled folders, `queued` from the publishing queue; a dated folder
 * declared `published` gives `published`. The content's draft / approved /
 * published axis is `Readiness`; the other states of the spec come with
 * their sources.
 */
export type ReleaseState = 'published' | 'planned' | 'queued'

/**
 * How far the content of a post has come, a separate axis from its release
 * state: the state folder of its content post (`drafts`, `approved` or
 * `published` of the ReelForge contract).
 */
export type Readiness = 'draft' | 'approved' | 'published'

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
  /** What the post offers, decided on the server (`server/publishing/offers.ts`). Absent from the scheduler's view. */
  offers?: PostOffers
  /**
   * Unique on the calendar: `<cf>#<kind>` for a post folder (dated folders,
   * the content folder, Instagram), `queue#<item id>` for a queue item. Built
   * and read only by `shared/postIdentity`.
   */
  id: string
  /**
   * The post folder, relative to the folder it comes from: `<state folder>/<post id>`
   * in the content folder, `<scheduled folder>/<post id>` for a scheduled folder.
   * Never an absolute path.
   */
  cf: string
  name: string
  /** Optional editorial series, independent of the media format. */
  series?: string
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
  /** The id of the publishing queue item that holds this content, when it is queued (see `server/publishing/sources/queue.ts`). */
  queueItem?: string
  /**
   * What the latest recent publisher round did with this queued item when it
   * did not publish it: postponed, with its reason, or failed, with its error.
   * The next round tries again. Absent once the item is published.
   */
  lastRound?: LastRound
  /** The publishing options of the queue item (alt text, collaborators, location, reel cover, share to feed), when it has any. */
  options?: PublishingOptions
  /** The published media, when a source links the content to it. */
  published?: { media: string; permalink?: string }
  /**
   * A post published outside Studio (by hand, in Meta Business Suite): an
   * Instagram media of its day carries its caption, and nothing records it yet.
   */
  publishedElsewhere?: true
  /** The post's themes, from the ideas file. Absent when it has none. */
  themes?: string[]
  /** The hook of the post, from its copy.json. */
  hook?: string
  /** The first line of the caption, from copy.json or caption.txt. */
  caption?: string
  /** The slides of a carousel: its rendered slide files, else `slides` of copy.json. */
  slides?: number
  /** A planned post with no rendered file of its format (no slides, no reel.mp4, no image.jpg): it cannot be Ready nor published. */
  unrendered?: true
  /** A queued item whose files are at an address Instagram cannot download from (R2's S3 API): it will fail until queued again. */
  unreachableMedia?: true
  /** A carousel with more than 10 slides: the Instagram API publishes at most 10, so it is published by hand (plan B export). */
  overSlideLimit?: true
  /** The URL of the post's preview image (`/api/preview?id=<id>`), when the renders folder holds one. */
  preview?: string
  /** The state folder of the matching content post. Absent when no content post matches. */
  readiness?: Readiness
  /** Dated before today and not published by any source. */
  overdue?: true
  /** Still a draft, and dated today or within the next days (see `server/publishing/attention/`). */
  draftSoon?: true
  /**
   * For each theme of the post that other posts share, those posts, by date,
   * however far apart. Absent when no other post shares a theme.
   */
  themeHistory?: ThemeHistory[]
}

/**
 * Why the publisher postponed an item (the queue contract's round report):
 * `limit`, over the content publishing limit; `processing`, the reel is still
 * processing; `spacing`, too close to another publication; `quiet-hours`,
 * inside the configured quiet hours.
 */
export const POSTPONE_REASONS = ['limit', 'processing', 'spacing', 'quiet-hours'] as const
export type PostponeReason = (typeof POSTPONE_REASONS)[number]

/** How each postpone reason reads on the calendar and in Needs attention. */
export const POSTPONE_REASON_TEXTS: Record<PostponeReason, string> = {
  limit: 'over the content publishing limit',
  processing: 'the reel is still processing',
  spacing: 'too close to another publication',
  'quiet-hours': 'inside the quiet hours',
}

/** A publisher round that did not publish a queued item; `at` is when the round ran (UTC). */
/**
 * Why the publisher failed an item, when Studio must act on it (the round
 * report's `failed[].reason`). container-kept: a reel container PUBLISHED while
 * the reel is not on the profile, kept so it is never published twice.
 */
export const FAILURE_REASONS = ['container-kept'] as const
export type FailureReason = (typeof FAILURE_REASONS)[number]

export type LastRound =
  | { status: 'postponed'; reason: PostponeReason; at: string }
  | { status: 'failed'; error: string; reason?: FailureReason; at: string }

/** The other posts of one theme, for the details of a post. */
export interface ThemeHistory {
  theme: string
  posts: Pick<CalendarPost, 'id' | 'name' | 'kind' | 'date' | 'state'>[]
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
  /**
   * A queue manifest entry the publisher skips (the queue contract's item
   * rules): its id and day when they can be read, and why. Needs attention
   * lists it; it is never on the calendar as Queued.
   */
  skippedItem?: { id?: string; date?: string; problem: string }
}

export interface CalendarData {
  /** How often an open calendar should check for new posts on a configured Instagram account. */
  instagramRefreshMs?: number
  /** Local plan edits are enabled independently of queue scheduling. */
  planning?: true
  posts: CalendarPost[]
  problems?: CalendarProblem[]
  /** Present when the server computes signals (see `server/publishing/signals/`). */
  signals?: CalendarSignals
  /** A shortlist of the undated posts that could fill each empty day (see `server/publishing/candidates/`). */
  candidates?: DayCandidates[]
  /** Every candidate, ranked: the list the shortlists are drawn from. */
  candidatePool?: Candidate[]
  /** What needs the owner's attention (see `server/publishing/attention/`). */
  attention?: AttentionItem[]
  /** Present when a profile has a project: a post published outside Studio can be recorded in it (`POST /api/publication/post/*`). */
  recording?: true
  /** Present when scheduling is on (`STUDIO_QUEUE`, see `server/publishing/scheduling/`): the suggested times of day. */
  scheduling?: {
    times: string[]
    /** Why nothing can be queued now (the public media address is unusable): Publish waits for it. */
    problem?: string
  }
  /**
   * The configured times of day (`STUDIO_SCHEDULE_TIMES`), sent with or
   * without a queue: the first is the default slot of a post not yet queued.
   * Absent when none is configured.
   */
  slotTimes?: string[]
  /**
   * The profile's IANA time zone (`STUDIO_TIMEZONE`), when it has one: today
   * and the offset of a slot are counted in it. This machine's without it.
   */
  timeZone?: string
}

/** A profile of this Studio, as `GET /api/profiles` lists it: no path, no bucket, no secret. */
export interface ProfileSummary {
  id: string
  label: string
  /** Why the profile's settings cannot be used now (a folder gone): fix them in Settings. */
  problem?: string
}

/**
 * Why an item needs attention:
 * - `overdue`: a post dated before today that no source published;
 * - `draft-soon`: a post scheduled within the next days whose content is still a draft;
 * - `broken-link`: a symbolic link that points to nothing;
 * - `published-twin`: a post of a published dated folder whose content post is still approved;
 * - `no-theme`: a post from today to the end of the horizon that the ideas source gives no theme;
 * - `over-10-slides`: a carousel of the horizon with more than 10 slides, which must be published by hand;
 * - `unreachable-media`: a queued item whose files Instagram cannot download, to unschedule and publish again;
 * - `not-rendered`: a planned post of the horizon with no rendered file, to render in ReelForge;
 * - `publish-failed`: a queued item the latest recent publisher round failed to publish;
 * - `publish-postponed`: a queued item the latest recent publisher round postponed;
 * - `queue-skipped`: a queue manifest entry the publisher skips every round, with the reason;
 * - `idea-stage`: an idea of the Idea Lake whose stage disagrees with its linked post, left as it is (`server/ideas/followPublishing.ts`);
 * - `idea-unreadable`: a note of the ideas folder Studio cannot read, with the reason;
 * - `media-unresolved`: a recorded publication with no single verified Instagram media (missing, ambiguous, another account or format), left untouched.
 */
export type AttentionKind =
  | 'queue-skipped'
  | 'publish-failed'
  | 'publish-postponed'
  | 'overdue'
  | 'draft-soon'
  | 'broken-link'
  | 'published-twin'
  | 'no-theme'
  | 'over-10-slides'
  | 'not-rendered'
  | 'unreachable-media'
  | 'idea-stage'
  | 'idea-unreadable'
  | 'media-unresolved'

/** One thing that needs the owner's attention. Studio only reports it. */
export interface AttentionItem {
  kind: AttentionKind
  /** The id of the post concerned, when it is on the calendar. */
  post?: string
  /** That post's date. */
  date?: string
  /** The file or folder concerned, as the configuration names it. */
  path?: string
  message: string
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
  /** Days after today always checked for empty days (`STUDIO_HORIZON_DAYS`). */
  horizonDays?: number
  /** The last day checked for empty days: max(last scheduled day, today + horizon). Absent when nothing is checked. */
  horizonEnd?: string
  /** The last day from today on that holds a post, whatever its state. Absent when none does. */
  coveredUntil?: string
}

/** Where a candidate was found: a ReelForge Post brief, a Batch plan, or a post folder alone. */
export type CandidateOrigin = 'brief' | 'plan' | 'folder'

/**
 * An undated post. Its offers say which local changes it accepts.
 */
export interface Candidate {
  offers?: CandidateOffers
  /** The post id (its folder name, or the id of its brief or plan entry). */
  id: string
  name: string
  series?: string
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
  /** The URL of its preview image, when ReelForge rendered one. */
  preview?: string
  /** Its themes, from the ideas source. Absent when it has none. */
  themes?: string[]
  /**
   * Only in the shortlist of an empty day: the posts on the calendar that
   * share one of its themes and are fewer than `STUDIO_SAME_THEME_DAYS` days
   * from that day, by date. Absent when none is.
   */
  sameTheme?: SameThemeConflict[]
}

/** A post on the calendar near an empty day that shares a theme with a candidate for it. */
export interface SameThemeConflict {
  theme: string
  /** The id of the post on the calendar. */
  post: string
  name: string
  date: string
}

/**
 * How far a candidate has come, the badge of its card and the first key of
 * its rank: approved content, a Post brief with status `ready`, another brief
 * or a Batch plan entry, a plain draft folder.
 */
export const CANDIDATE_MATURITIES = ['approved', 'brief-ready', 'brief-draft', 'draft'] as const
export type CandidateMaturity = (typeof CANDIDATE_MATURITIES)[number]

export function candidateMaturity(candidate: Candidate): CandidateMaturity {
  if (candidate.state === 'approved') return 'approved'
  if (candidate.origin === 'brief' && candidate.briefStatus === 'ready') return 'brief-ready'
  if (candidate.origin === 'brief' || candidate.origin === 'plan') return 'brief-draft'
  return 'draft'
}

/** The shortlist of candidates suggested for one empty day. */
export interface DayCandidates {
  /** ISO date, `YYYY-MM-DD`. */
  date: string
  candidates: Candidate[]
}
