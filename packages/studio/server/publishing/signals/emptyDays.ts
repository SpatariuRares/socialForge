import type { CalendarPost, EmptyDay } from '../../../shared/calendar'
import { addDays } from './days'

export interface EmptyDaysOptions {
  /** ISO date of today, `YYYY-MM-DD`. */
  today: string
  /** The target number of posts per day. */
  postsPerDay: number
  /** Days after today always checked, past the last scheduled post. Default 0. */
  horizonDays?: number
}

/** The last day empty days are flagged up to: max(last scheduled day from today on, today + horizon). */
export function horizonEnd(posts: Pick<CalendarPost, 'date'>[], options: EmptyDaysOptions): string | undefined {
  const horizon = options.horizonDays ?? 0
  let last: string | undefined = horizon > 0 ? addDays(options.today, horizon) : undefined
  for (const { date } of posts) if (date >= options.today && (last === undefined || date > last)) last = date
  return last
}

/**
 * The days from today to the horizon end (see `horizonEnd`) that hold fewer
 * posts than the target. Days before today are never flagged; without a
 * horizon, neither is anything when no post falls on or after today. Formats
 * do not matter: a day that repeats yesterday's format is not flagged.
 */
export function emptyDays(posts: Pick<CalendarPost, 'date'>[], options: EmptyDaysOptions): EmptyDay[] {
  const counts = new Map<string, number>()
  for (const { date } of posts) counts.set(date, (counts.get(date) ?? 0) + 1)
  const last = horizonEnd(posts, options)
  if (last === undefined) return []

  const flagged: EmptyDay[] = []
  for (let date = options.today; date <= last; date = addDays(date, 1)) {
    const count = counts.get(date) ?? 0
    if (count < options.postsPerDay) flagged.push({ date, count })
  }
  return flagged
}
