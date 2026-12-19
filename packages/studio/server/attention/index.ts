import type { AttentionItem, CalendarPost } from '../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { addDays, localToday } from '../signals/days'
import { brokenLinks, type LinkFolder } from './links'

export { withReadiness } from './readiness'
export { withSlideLimit, SCHEDULABLE_SLIDES } from './slides'
export type { LinkFolder } from './links'

/** How many days ahead a scheduled draft is flagged: dated today up to today + 3. */
export const DRAFT_SOON_DAYS = 3

export interface AttentionOptions {
  /** Today's ISO date, read on every load. Defaults to this machine's date. */
  today?: () => string
  /** The labels of the dated folders declared `published` (see `STUDIO_DATED_FOLDERS`). */
  publishedFolders?: string[]
  /** The folders checked for symbolic links that point to nothing. */
  linkFolders?: LinkFolder[]
}

/**
 * Wrap a calendar source so its posts carry `overdue` and `draftSoon`, and
 * its data an `attention` list: overdue posts, scheduled drafts close to
 * their date, broken links, then approved posts that a published dated
 * folder holds. Expects posts that already carry their readiness
 * (`withReadiness`). Only reads.
 */
export function withAttention(source: CalendarSource, options: AttentionOptions = {}): CalendarSource {
  const today = options.today ?? (() => localToday())
  return async () => {
    const data = await source()
    const day = today()
    const labels = options.publishedFolders ?? []
    const soon = addDays(day, DRAFT_SOON_DAYS)
    const posts = data.posts.map((post) => {
      const flagged: CalendarPost = { ...post }
      if (isOverdue(post, day, labels)) flagged.overdue = true
      if (post.state !== 'published' && post.readiness === 'draft' && post.date >= day && post.date <= soon) flagged.draftSoon = true
      return flagged
    })

    const byDate = [...posts].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    const attention: AttentionItem[] = [
      ...byDate
        .filter((post) => post.overdue)
        .map((post) => ({ kind: 'overdue' as const, post: post.id, date: post.date, message: `dated ${post.date} and not published` })),
      ...byDate
        .filter((post) => post.draftSoon)
        .map((post) => ({ kind: 'draft-soon' as const, post: post.id, date: post.date, message: `scheduled ${post.date} and still a draft` })),
      ...(await brokenLinks(options.linkFolders ?? [])).map((path) => ({
        kind: 'broken-link' as const,
        path,
        message: 'symbolic link to a file or folder that does not exist',
      })),
      ...publishedTwins(byDate, labels),
    ]
    return { ...data, posts, attention }
  }
}

/**
 * Dated before today and published by no source: a record, a queue outcome, a
 * content post in the published state, a published folder, Instagram.
 */
function isOverdue(post: CalendarPost, today: string, labels: string[]): boolean {
  return (
    post.date < today &&
    post.state !== 'published' &&
    post.published === undefined &&
    // A content post in the published state counts, with or without publication.json (published by hand).
    post.readiness !== 'published' &&
    publishedFolderOf(post, labels) === undefined
  )
}

/** The folder of a published dated folder that holds the post, by its `cf` or one of its `alsoIn`. */
function publishedFolderOf(post: CalendarPost, labels: string[]): string | undefined {
  return [post.cf, ...(post.alsoIn ?? []).map((entry) => entry.cf)].find((cf) =>
    labels.some((label) => cf.startsWith(`${label}/`)),
  )
}

function publishedTwins(posts: CalendarPost[], labels: string[]): AttentionItem[] {
  return posts.flatMap((post) => {
    if (post.readiness !== 'approved') return []
    const path = publishedFolderOf(post, labels)
    if (path === undefined) return []
    return [
      { kind: 'published-twin' as const, post: post.id, date: post.date, path, message: 'in a published folder, but its content post is still approved' },
    ]
  })
}
