import type { CalendarData } from '../shared/calendar'

/**
 * Where the server gets calendar data from.
 *
 * Posts will later be read from disk (project folders, the queue, the ideas
 * file). Until then the calendar is always empty.
 */
export type CalendarSource = () => Promise<CalendarData>

export const emptyCalendar: CalendarSource = async () => ({ posts: [] })
