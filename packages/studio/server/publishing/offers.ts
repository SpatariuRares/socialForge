/**
 * What each post of a calendar offers, decided once from the calendar
 * snapshot (post state, queue, recording), the planning targets and today.
 * The page renders these offers; the planning routes refuse what a post does
 * not offer with the same reason.
 */
import type { CalendarData, CalendarPost, Candidate } from '../../shared/calendar'
import { dayRefusal, type CandidateOffers, type MarkPublishedOffer, type MoveOffer, type Offer, type PostOffers, type PublishOffer } from '../../shared/postOffers'
import { postState } from '../../shared/postStates'
import type { EditTarget } from './planning/targets'

/** What planning can change: the posts and the candidates whose folders are Studio's alone. */
export interface PlanTargets {
  posts: ReadonlyMap<string, EditTarget>
  pool: ReadonlyMap<string, EditTarget>
}

export interface OfferContext {
  /** Today's ISO date in the profile's time zone. */
  today: string
  /** Absent when planning is off. */
  plan?: PlanTargets
}

const yes: Offer = { ok: true }
const no = (reason: string) => ({ ok: false as const, reason })

const PLANNING_OFF = 'Local editorial changes are off for this profile.'
const NOT_LOCAL = 'Studio cannot change this post: its folders are not only on the calendar.'
const NOT_MOVABLE = 'This post has no movable delivery.'
const NO_DRAFTS = 'This post has no drafts folder of its format to go back to.'
const NO_QUEUE = 'Connect the queue in Settings to change it.'
const NOT_RENDERED = 'Not rendered: render it in ReelForge.'

interface Facts {
  today: string
  queue: boolean
  recording: boolean
  planning: boolean
}

/** Approve, return to draft and move by plan: what a planning target allows. */
function planOffers(state: 'draft' | 'approved' | undefined, target: EditTarget | undefined, facts: Facts): CandidateOffers {
  const locked = no(facts.planning ? NOT_LOCAL : PLANNING_OFF)
  if (!target) return { approve: locked, returnToDraft: locked, move: locked }
  return {
    approve: state === 'draft' ? yes : no('It is already approved.'),
    returnToDraft: state === 'approved' ? yes : no('It is still a draft.'),
    move: target.delivery?.target ? { ok: true, by: 'plan' } : no(NOT_MOVABLE),
  }
}

function queueMove(post: CalendarPost, facts: Facts): MoveOffer {
  if (!facts.queue) return no(NO_QUEUE)
  if (post.state === 'published') return no('It is already published: it stays where it is.')
  if (post.time === undefined) return no('The queue gives it no time to keep on another day.')
  return { ok: true, by: 'queue' }
}

function publishOffer(post: CalendarPost, facts: Facts): PublishOffer {
  switch (postState(post)) {
    case 'draft':
      return no(post.unrendered ? NOT_RENDERED : 'Approve it first.')
    case 'queued':
    case 'failed':
      return no('It is already in the queue.')
    case 'published':
    case 'published-elsewhere':
      return no('It is already out on Instagram.')
  }
  if (post.overSlideLimit) return no('The Instagram API takes at most 10 slides: export it and post it by hand.')
  if (!facts.queue) return { ...no('Connect the queue in Settings to publish it.'), prepare: true }
  return { ok: true, onItsDay: dayRefusal(post.date, facts.today) === undefined }
}

function markPublished(post: CalendarPost, facts: Facts): MarkPublishedOffer {
  // A queue item the publisher published: record what it posted.
  if (post.queueItem && post.state === 'published') return facts.queue ? { ok: true, by: 'queue' } : no(NO_QUEUE)
  if (!facts.recording) return no('This profile has no project to record it in.')
  if (post.publishedElsewhere) return { ok: true, by: 'detected' }
  if (post.unrendered) return no(NOT_RENDERED)
  if (post.queueItem) return no('It is in the queue: the publisher records it.')
  if (post.offPlan || post.readiness === undefined) return no('No project post matches it.')
  if (post.state === 'published' || post.readiness === 'published') return no('It is already recorded as published.')
  return { ok: true, by: 'manual' }
}

export function postOffers(post: CalendarPost, target: EditTarget | undefined, facts: Facts): PostOffers {
  const queued = post.queueItem !== undefined
  const plan = planOffers(post.readiness === 'draft' || post.readiness === 'approved' ? post.readiness : undefined, target, facts)
  const locked = no(facts.planning ? NOT_LOCAL : PLANNING_OFF)
  return {
    ...plan,
    move: queued ? queueMove(post, facts) : plan.move,
    unplan: !target ? locked : target.date && target.delivery?.target && target.delivery.draft ? yes : no(NO_DRAFTS),
    publish: publishOffer(post, facts),
    unschedule: !queued
      ? no('It is not in the queue.')
      : !facts.queue ? no(NO_QUEUE)
      : post.state === 'published' ? no('It is already published: it stays in the queue.')
      : yes,
    markPublished: markPublished(post, facts),
    export: postState(post) === 'ready' && post.overSlideLimit ? yes : no('Only a Ready carousel of more than 10 slides is exported to post by hand.'),
  }
}

export function candidateOffers(candidate: Candidate, target: EditTarget | undefined, facts: Facts): CandidateOffers {
  return planOffers(candidate.state === 'approved' ? 'approved' : 'draft', target, facts)
}

function factsOf(data: CalendarData, context: OfferContext): Facts {
  return { today: context.today, queue: Boolean(data.scheduling), recording: Boolean(data.recording), planning: Boolean(context.plan) }
}

/** The offers of one post of the snapshot, for a route about to change it. */
export function offersOf(data: CalendarData, post: CalendarPost, context: OfferContext): PostOffers {
  return postOffers(post, context.plan?.posts.get(post.id), factsOf(data, context))
}

/** The offers of one candidate of the snapshot. */
export function candidateOffersOf(data: CalendarData, candidate: Candidate, context: OfferContext): CandidateOffers {
  return candidateOffers(candidate, context.plan?.pool.get(candidate.id), factsOf(data, context))
}

/** The last step of the profile calendar: every post and candidate carries what it offers. */
export function withOffers(data: CalendarData, context: OfferContext): CalendarData {
  const candidate = (item: Candidate): Candidate => ({ ...item, offers: candidateOffersOf(data, item, context) })
  return {
    ...data,
    posts: data.posts.map((post) => ({ ...post, offers: offersOf(data, post, context) })),
    ...(data.candidatePool && { candidatePool: data.candidatePool.map(candidate) }),
    ...(data.candidates && { candidates: data.candidates.map((day) => ({ ...day, candidates: day.candidates.map(candidate) })) }),
  }
}
