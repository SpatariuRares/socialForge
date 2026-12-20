import type { CalendarPost, WeekReels } from '../../../shared/calendar'
import { mondayOf } from './days'

/**
 * The number of reels in each Monday-to-Sunday week (the weeks of the
 * Monday-first grid), in week order. Weeks without reels are left out. The
 * quota they are compared with is a soft target, not an error.
 */
export function weeklyReels(posts: Pick<CalendarPost, 'date' | 'kind'>[]): WeekReels[] {
  const counts = new Map<string, number>()
  for (const { date, kind } of posts) {
    if (kind !== 'reel') continue
    const week = mondayOf(date)
    counts.set(week, (counts.get(week) ?? 0) + 1)
  }
  return [...counts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, reels]) => ({ week, reels }))
}
