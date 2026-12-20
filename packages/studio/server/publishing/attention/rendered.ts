import type { AttentionItem } from '../../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { localToday } from '../signals/days'

export interface RenderCheckOptions {
  /** Today's ISO date, read on every load. Defaults to this machine's date. */
  today?: () => string
}

/**
 * Wrap a calendar source so the posts not rendered (`unrendered`, set by
 * `withPostDetails`) from today to the end of the horizon
 * (`signals.horizonEnd`, else today) are added to `attention`: nothing can be
 * published until ReelForge renders them. Only reads.
 */
export function withRenderCheck(source: CalendarSource, options: RenderCheckOptions = {}): CalendarSource {
  const today = options.today ?? (() => localToday())
  return async () => {
    const data = await source()
    const day = today()
    const end = data.signals?.horizonEnd ?? day
    const items: AttentionItem[] = data.posts
      .filter((post) => post.unrendered && post.date >= day && post.date <= end)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
      .map((post) => ({ kind: 'not-rendered', post: post.id, date: post.date, message: 'Not rendered: render it in ReelForge' }))
    return { ...data, ...((data.attention || items.length > 0) && { attention: [...(data.attention ?? []), ...items] }) }
  }
}
