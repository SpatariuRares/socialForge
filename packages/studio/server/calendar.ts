import type { CalendarData } from '../shared/calendar'

/**
 * Where the server gets calendar data from.
 *
 * With a project configured the source is `readProjectCalendar`; without
 * one the calendar is empty.
 */
export type CalendarSource = () => Promise<CalendarData>

export const emptyCalendar: CalendarSource = async () => ({ posts: [] })
