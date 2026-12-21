/**
 * The states of a post as the owner reads them, one sequence named the same
 * on the chips, in the details, in the legend and in Needs attention:
 * Draft → Ready → Queued → Published (or Published elsewhere), and Failed.
 * Each state says what comes next and which actions take that step.
 *
 * A date on the calendar is only editorial intent: Ready (approved) content
 * goes out only once Publish puts it in the queue.
 */
import type { CalendarPost } from './calendar'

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

/** The actions a state offers on the post. */
export type NextAction =
  | 'approve'
  | 'return-to-draft'
  | 'publish'
  | 'connect-queue'
  | 'export'
  | 'mark-published'
  | 'move'
  | 'unschedule'
  | 'open'

export const NEXT_ACTION_NAMES: Record<NextAction, string> = {
  approve: 'Approve',
  'return-to-draft': 'Return to draft',
  publish: 'Publish',
  'connect-queue': 'Connect the queue',
  export: 'Export',
  'mark-published': 'Mark as published',
  move: 'Move',
  unschedule: 'Unschedule',
  open: 'Open on Instagram',
}

export interface NextStep {
  text: string
  actions: NextAction[]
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

/** Why a post cannot go on a day before today, on the calendar and in the planning routes. */
export const PAST_DAY_REFUSAL = 'Choose today or a later day: a post cannot go on a day that has passed.'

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
      if (post.unrendered) return { text: 'Not rendered: render it in ReelForge.', actions: [] }
      return {
        text: post.draftSoon ? `${approveBy(post.date)}: it is planned for that day.` : 'Approve it when the content is done.',
        actions: ['approve'],
      }
    case 'ready':
      // The Instagram API takes at most 10 slides: such a carousel is published by hand, queue or not.
      if (post.overSlideLimit) {
        if (context.instagramSync) {
          return {
            text: 'Export the slides and post them by hand. Studio checks Instagram automatically for a matching post.',
            actions: ['export'],
          }
        }
        return {
          text: 'Publish it by hand: the Instagram API takes at most 10 slides. Export it, post it, then mark it as published.',
          actions: ['export', 'mark-published'],
        }
      }
      if (context.queue === false) {
        return { text: 'Connect the queue in Settings to publish it: until then nothing goes out.', actions: ['connect-queue', 'return-to-draft'] }
      }
      return { text: 'Publish it to put it in the queue: until then nothing goes out.', actions: ['publish', 'return-to-draft'] }
    case 'queued':
      return {
        text: `Goes out ${shortDay(post.date)}${post.time ? ` at ${post.time}` : ''}. Until then it can be moved or unscheduled.`,
        actions: ['move', 'unschedule'],
      }
    case 'failed':
      return { text: 'The publisher could not post it. The next round tries again; move or unschedule it to change that.', actions: ['move', 'unschedule'] }
    case 'published':
      return { text: 'Out on Instagram.', actions: ['open'] }
    case 'published-elsewhere':
      return { text: 'Published outside Studio, by hand or in Business Suite.', actions: ['open'] }
  }
}
