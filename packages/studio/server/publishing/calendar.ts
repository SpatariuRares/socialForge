import { DATE_SOURCES, type CalendarData, type CalendarPost } from '../../shared/calendar'
import { samePost } from '../../shared/postIdentity'

/**
 * Where the server gets calendar data from.
 *
 * With a project configured the source is `readProjectCalendar`; without
 * one the calendar is empty.
 */
export type CalendarSource = () => Promise<CalendarData>

export const emptyCalendar: CalendarSource = async () => ({ posts: [] })

/**
 * One source that reads several: their posts on one calendar (sorted by
 * date, then time of day, a post without a time first) and their problems
 * together.
 *
 * A content that several sources read (see `samePost` in `shared/postIdentity`) appears once, with
 * the date of the first source in `DATE_SOURCES` order; the others are
 * listed in `alsoIn`. A media id or permalink another source knows is kept.
 */
export function mergeCalendars(sources: CalendarSource[]): CalendarSource {
  return async () => {
    const calendars = await Promise.all(sources.map((source) => source()))
    const posts = mergePosts(calendars.flatMap((calendar, source) => calendar.posts.map((post) => ({ post, source }))))
    posts.sort(
      (a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.id.localeCompare(b.id),
    )
    return { posts, problems: calendars.flatMap((calendar) => calendar.problems ?? []) }
  }
}

const rank = (post: CalendarPost) => {
  const index = DATE_SOURCES.indexOf(post.dateSource ?? 'folder')
  return index === -1 ? DATE_SOURCES.length : index
}

/** Merge the posts of several sources; `source` is the index of the source that read each one. */
function mergePosts(all: { post: CalendarPost; source: number }[]): CalendarPost[] {
  const kept: { post: CalendarPost; sources: Set<number> }[] = []
  // Stable sort: within one date source the order of the sources is kept.
  for (const { post, source } of [...all].sort((a, b) => rank(a.post) - rank(b.post))) {
    // Entries of the same source are never merged.
    const winner = kept.find(
      (other) => other.post.kind === post.kind && !other.sources.has(source) && samePost(other.post.cf, post.cf),
    )
    if (!winner) {
      kept.push({ post: { ...post }, sources: new Set([source]) })
      continue
    }
    winner.sources.add(source)
    const merged = winner.post
    merged.alsoIn = [...(merged.alsoIn ?? []), { dateSource: post.dateSource ?? 'folder', cf: post.cf }]
    if (post.published) merged.published = { ...post.published, ...merged.published }
    if (post.permalink && !merged.permalink) merged.permalink = post.permalink
    if (post.queueItem && !merged.queueItem) merged.queueItem = post.queueItem
    if (post.lastRound && !merged.lastRound) merged.lastRound = post.lastRound
    if (post.options && !merged.options) merged.options = post.options
  }
  return kept.map(({ post }) => post)
}
