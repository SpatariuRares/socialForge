import type { CalendarData } from '../shared/calendar'

/**
 * Where the server gets calendar data from.
 *
 * With a project configured the source is `readProjectCalendar`; without
 * one the calendar is empty.
 */
export type CalendarSource = () => Promise<CalendarData>

export const emptyCalendar: CalendarSource = async () => ({ posts: [] })

/**
 * One calendar from several sources: every post of each, sorted by day,
 * then time (a post without a time comes first in its day), then id. It does
 * not choose between sources that date the same post.
 */
export function combineSources(sources: CalendarSource[]): CalendarSource {
  return async () => {
    const posts = (await Promise.all(sources.map((source) => source()))).flatMap((data) => data.posts)
    posts.sort(
      (a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.id.localeCompare(b.id),
    )
    return { posts }
  }
}
