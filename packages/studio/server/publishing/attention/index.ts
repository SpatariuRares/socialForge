import { POSTPONE_REASON_TEXTS, type AttentionItem, type CalendarPost, type LastRound } from '../../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { addDays, localToday } from '../signals/days'
import { brokenLinks, type LinkFolder } from './links'
import { isPublished, publishedFolderOf } from './published'

export { withReadiness } from './readiness'
export { withSlideLimit, SCHEDULABLE_SLIDES } from './slides'
export { withRenderCheck } from './rendered'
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
 * its data an `attention` list: queue entries the publisher skips (taken out
 * of the problems), queued items the publisher failed to publish,
 * then those it postponed, with their reason (`lastRound`), overdue posts, scheduled drafts close to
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
    // A queue entry the publisher skips is not a problem of the calendar: it needs the owner's attention.
    const skipped = (data.problems ?? []).filter((problem) => problem.skippedItem)
    const problems = (data.problems ?? []).filter((problem) => !problem.skippedItem)
    const attention: AttentionItem[] = [
      ...skipped.map(({ path, skippedItem }) => ({
        kind: 'queue-skipped' as const,
        ...(skippedItem!.date !== undefined && { date: skippedItem!.date }),
        path,
        message: `queue item ${skippedItem!.id ?? 'without an id'} is skipped by the publisher every round: ${skippedItem!.problem}. Publish the post again from Studio; the skipped entry can then be removed from manifest.json by hand`,
      })),
      ...byDate
        .filter((post) => post.unreachableMedia)
        .map((post) => ({
          kind: 'unreachable-media' as const,
          post: post.id,
          date: post.date,
          message: 'queued with an address Instagram cannot download: fix the public media address in Settings, then unschedule it and publish it again',
        })),
      ...(['failed', 'postponed'] as const).flatMap((status) =>
        byDate.flatMap((post) =>
          post.lastRound?.status === status
            ? [{ kind: `publish-${status}` as const, post: post.id, date: post.date, message: roundMessage(post.lastRound) }]
            : [],
        ),
      ),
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
    if (skipped.length === 0) return { ...data, posts, attention }
    const { problems: _all, ...rest } = data
    return { ...rest, posts, attention, ...(problems.length > 0 && { problems }) }
  }
}

/**
 * A failure with the reason `container-kept`: a reel container Meta reports
 * PUBLISHED while the reel is not on the profile. The publisher keeps the
 * container, so that it never publishes the reel twice, and the item fails
 * every round until its entry is removed from containers.json by hand. Studio
 * goes by the reason, never by the text of the error.
 */
const KEPT_CONTAINER_REMEDY =
  'It fails every round until its entry is removed by hand from containers.json in the private bucket: check the reel on Instagram first, then remove the entry so the next round creates a new container'

function roundMessage(round: LastRound): string {
  if (round.status === 'postponed') return `postponed in the round of ${round.at}: ${POSTPONE_REASON_TEXTS[round.reason]}`
  const failed = `failed in the round of ${round.at}: ${round.error}`
  return round.reason === 'container-kept' ? `${failed}. ${KEPT_CONTAINER_REMEDY}` : failed
}

/**
 * Dated before today and published by no source: a record, a queue outcome, a
 * content post in the published state, a published folder, Instagram.
 */
function isOverdue(post: CalendarPost, today: string, labels: string[]): boolean {
  return post.date < today && !isPublished(post, labels)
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
