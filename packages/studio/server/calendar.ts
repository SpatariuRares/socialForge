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
 * One source that reads several, in order: their posts side by side (sorted
 * by date, then time of day, a post without a time first) and their problems
 * together. It does no date precedence between sources.
 */
export function mergeCalendars(sources: CalendarSource[]): CalendarSource {
  return async () => {
    const calendars = await Promise.all(sources.map((source) => source()))
    const posts = calendars.flatMap((calendar) => calendar.posts)
    posts.sort(
      (a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.id.localeCompare(b.id),
    )
    return { posts, problems: calendars.flatMap((calendar) => calendar.problems ?? []) }
  }
}
