/**
 * The states of a post as the owner reads them, one sequence named the same
 * on the chips, in the details, in the legend and in Needs attention:
 * Draft → Ready → Queued → Published (or Published elsewhere), and Failed.
 * Each state says what comes next, in words; `shared/postOffers` holds what a post offers.
 *
 * A date on the calendar is only editorial intent: Ready (approved) content
 * goes out only once Publish puts it in the queue.
 */
import type { CalendarPost } from './calendar'
import { CONNECT_QUEUE, NOT_RENDERED } from './postOffers'

export const POST_STATES = ['draft', 'ready', 'queued', 'published', 'published-elsewhere', 'failed'] as const
export type PostState = (typeof POST_STATES)[number]

export const POST_STATE_NAMES: Record<PostState, string> = {
  draft: 'Draft',
  ready: 'Ready',
  queued: 'Queued',
  published: 'Published',
  'published-elsewhere': 'Published elsewhere',
  failed: 'Failed',
}

/** What each state means, in one line: the legend. */
export const POST_STATE_MEANINGS: Record<PostState, string> = {
  draft: 'The content is still being made.',
  ready: 'Approved, on its day, not in the queue yet.',
  queued: 'In the queue: the publisher posts it at its time.',
  published: 'Out on Instagram, through the queue or recorded.',
  'published-elsewhere': 'Out on Instagram, published outside Studio.',
  failed: 'The publisher could not post it; the next round tries again.',
}

/** What comes next for a post, in words. What it offers is decided on the server (`shared/postOffers`). */
export interface NextStep {
  text: string
}

/** What the state of a post is read from; `publishedElsewhere` marks a post published outside Studio. */
export type StatedPost = Pick<CalendarPost, 'state' | 'date' | 'time' | 'readiness' | 'lastRound' | 'offPlan' | 'draftSoon' | 'overSlideLimit' | 'unrendered'> & {
  publishedElsewhere?: boolean
}

export function postState(post: StatedPost): PostState {
  if (post.state !== 'published' && post.lastRound?.status === 'failed') return 'failed'
  if (post.publishedElsewhere || post.offPlan) return 'published-elsewhere'
  if (post.state === 'published' || post.readiness === 'published') return 'published'
  if (post.state === 'queued') return 'queued'
  // Approved content with nothing rendered is not ready: there is nothing to publish yet.
  return post.readiness === 'approved' && !post.unrendered ? 'ready' : 'draft'
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `2026-12-21` as `Mon 21 Dec`, read as a calendar day (no time zone). */
export function shortDay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  return `${weekdays[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]} ${day} ${months[month - 1]}`
}

/** The deadline of a draft close to its day: `Approve by Mon 21 Dec`. */
export function approveBy(date: string): string {
  return `Approve by ${shortDay(date)}`
}

/** What the profile can do: `queue`, whether a queue is connected to publish into (the default). */
export interface StepContext {
  queue?: boolean
  instagramSync?: boolean
}

export function nextStep(post: StatedPost, context: StepContext = {}): NextStep {
  switch (postState(post)) {
    case 'draft':
      if (post.unrendered) return { text: NOT_RENDERED }
      return {
        text: post.draftSoon ? `${approveBy(post.date)}: it is planned for that day.` : 'Approve it when the content is done.',
      }
    case 'ready':
      // The Instagram API takes at most 10 slides: such a carousel is published by hand, queue or not.
      if (post.overSlideLimit) {
        if (context.instagramSync) {
          return {
            text: 'Export the slides and post them by hand. Studio checks Instagram automatically for a matching post.',
          }
        }
        return {
          text: 'Publish it by hand: the Instagram API takes at most 10 slides. Export it, post it, then mark it as published.',
        }
      }
      if (context.queue === false) {
        return { text: `${CONNECT_QUEUE} to publish it: until then nothing goes out.` }
      }
      return { text: 'Publish it to put it in the queue: until then nothing goes out.' }
    case 'queued':
      return {
        text: `Goes out ${shortDay(post.date)}${post.time ? ` at ${post.time}` : ''}. Until then it can be moved or unscheduled.`,
      }
    case 'failed':
      return { text: 'The publisher could not post it. The next round tries again; move or unschedule it to change that.' }
    case 'published':
      return { text: 'Out on Instagram.' }
    case 'published-elsewhere':
      return { text: 'Published outside Studio, by hand or in Business Suite.' }
  }
}
