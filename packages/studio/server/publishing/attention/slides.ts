import type { AttentionItem } from '../../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { localToday } from '../signals/days'
import { isPublished } from './published'

/** The most items the Instagram API publishes in one carousel. */
export const SCHEDULABLE_SLIDES = 10

export interface SlideLimitOptions {
  /** Today's ISO date, read on every load. Defaults to this machine's date. */
  today?: () => string
  /** The labels of the dated folders declared `published` (see `STUDIO_DATED_FOLDERS`). */
  publishedFolders?: string[]
}

/**
 * Wrap a calendar source so each carousel not yet published, by any source,
 * with more than 10 slides carries `overSlideLimit`: the Instagram API
 * publishes at most 10 items, so it must be published by hand. Those from today to
 * the end of the horizon (`signals.horizonEnd`, else today) are added to
 * `attention`.
 * Expects posts that carry their slide count (`withPostDetails`): the count
 * comes from the post's own files.
 */
export function withSlideLimit(source: CalendarSource, options: SlideLimitOptions = {}): CalendarSource {
  const today = options.today ?? (() => localToday())
  return async () => {
    const data = await source()
    const day = today()
    const end = data.signals?.horizonEnd ?? day
    const labels = options.publishedFolders ?? []
    const posts = data.posts.map((post) =>
      post.kind === 'carousel' && (post.slides ?? 0) > SCHEDULABLE_SLIDES && !isPublished(post, labels)
        ? { ...post, overSlideLimit: true as const }
        : post,
    )
    const items: AttentionItem[] = posts
      .filter((post) => post.overSlideLimit && post.date >= day && post.date <= end)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
      .map((post) => ({
        kind: 'over-10-slides',
        post: post.id,
        date: post.date,
        message: `${post.slides} slides: the Instagram API publishes at most 10, so Studio cannot publish it automatically. Export it from its details and publish by hand`,
      }))
    return { ...data, posts, ...((data.attention || items.length > 0) && { attention: [...(data.attention ?? []), ...items] }) }
  }
}
