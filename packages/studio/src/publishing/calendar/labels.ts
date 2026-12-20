import type { AttentionKind, Candidate, CandidateMaturity, CalendarPost, DateSource, Format, PostponeReason, Readiness, ReleaseState, SameThemeConflict } from '../../../shared/calendar'

/** How each source that can give a post its date is named on the calendar. */
export const dateSourceLabels: Record<DateSource, string> = {
  publication: 'publication.json',
  instagram: 'Instagram',
  queue: 'queue',
  folder: 'folder name',
}

export const formatLabels: Record<Format, string> = {
  reel: 'Reel',
  carousel: 'Carousel',
  image: 'Image',
}

export const stateLabels: Record<ReleaseState, string> = {
  published: 'Published',
  queued: 'Queued',
  planned: 'Planned',
}

export const readinessLabels: Record<Readiness, string> = {
  draft: 'Draft',
  approved: 'Approved',
  published: 'Published',
}

export const attentionLabels: Record<AttentionKind, string> = {
  'publish-failed': 'Publish failed',
  'publish-postponed': 'Postponed',
  overdue: 'Overdue',
  'draft-soon': 'Draft soon',
  'broken-link': 'Broken link',
  'published-twin': 'Published twin',
  'no-theme': 'No theme',
  'over-10-slides': 'Over 10 slides',
}

/** The state a chip shows: the content state of a planned post when known, else its release state. */
export function chipState(post: Pick<CalendarPost, 'state' | 'readiness'>): string {
  return post.state === 'planned' && post.readiness ? post.readiness : post.state
}

const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `2026-12-20` as `Sun 20 Dec 2026`, read as a calendar day (no time zone). */
export function formatDay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return `${weekdayNames[weekday]} ${day} ${monthNames[month - 1]} ${year}`
}

/** The title of a month, e.g. `December 2026`. */
export function monthTitle(year: number, month: number): string {
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  )
}

/** The badge of a candidate card. */
export const maturityLabels: Record<CandidateMaturity, string> = {
  approved: 'approved',
  'brief-ready': 'brief ready',
  'brief-draft': 'brief draft',
  draft: 'draft',
}

/** Where a candidate comes from, its formats and what blocks it. */
export function candidateMeta(candidate: Candidate): string {
  const origin =
    candidate.origin === 'brief'
      ? candidate.briefStatus === 'in-progress'
        ? 'brief in progress'
        : 'brief'
      : candidate.origin === 'plan'
        ? 'plan'
        : candidate.state === 'approved'
          ? 'approved'
          : 'draft'
  const parts = [origin]
  if (candidate.formats?.length) parts.push(candidate.formats.join(', '))
  if (candidate.blockedBy?.length) parts.push(`blocked by ${candidate.blockedBy.join(', ')}`)
  return parts.join(' · ')
}

export function daysApart(days: number): string {
  return days === 0 ? 'on the same day' : days === 1 ? '1 day apart' : `${days} days apart`
}

/** The warning of a candidate whose theme a post near its empty day has: `same theme as <post> on <date>`. */
export function sameThemeNote(conflict: SameThemeConflict): string {
  return `same theme as ${conflict.name} on ${formatDay(conflict.date)}`
}

/** The short form of a postpone reason, on a calendar chip. */
export const POSTPONE_REASON_LABELS: Record<PostponeReason, string> = {
  limit: 'limit',
  processing: 'processing',
  spacing: 'spacing',
  'quiet-hours': 'quiet hours',
}
