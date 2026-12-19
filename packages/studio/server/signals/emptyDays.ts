import type { CalendarPost, EmptyDay } from '../../shared/calendar'
import { addDays } from './days'

export interface EmptyDaysOptions {
  /** ISO date of today, `YYYY-MM-DD`. */
  today: string
  /** The target number of posts per day. */
  postsPerDay: number
}

/**
 * The days from today to the last scheduled day that hold fewer posts than
 * the target. Days before today are never flagged, and neither is anything
 * when no post falls on or after today. Formats do not matter: a day that
 * repeats yesterday's format is not flagged.
 */
export function emptyDays(posts: Pick<CalendarPost, 'date'>[], options: EmptyDaysOptions): EmptyDay[] {
  const counts = new Map<string, number>()
  let last: string | undefined
  for (const { date } of posts) {
    counts.set(date, (counts.get(date) ?? 0) + 1)
    if (date >= options.today && (last === undefined || date > last)) last = date
  }
  if (last === undefined) return []

  const flagged: EmptyDay[] = []
  for (let date = options.today; date <= last; date = addDays(date, 1)) {
    const count = counts.get(date) ?? 0
    if (count < options.postsPerDay) flagged.push({ date, count })
  }
  return flagged
}
