/**
 * What a post offers: every action Studio can take on it, each one allowed
 * or refused with its reason. The server decides them once
 * (`server/publishing/offers.ts`) and refuses an action a post does not
 * offer with the same reason; the components only render them.
 */

export type Refusal = { ok: false; reason: string }
export type Offer = { ok: true } | Refusal

/** A day change: on the calendar, by moving its folder (`plan`), or in the queue, at the same time (`queue`). */
export type MoveOffer = { ok: true; by: 'plan' | 'queue' } | Refusal

/**
 * Publish into the queue. `onItsDay`: its own day has not passed, so Publish
 * all can queue it there. A refusal with `prepare` still lets the owner set
 * the day, the time and the options: only the queue is missing.
 */
export type PublishOffer = { ok: true; onItsDay: boolean } | (Refusal & { prepare?: true })

/**
 * Record a publication: of a queue item the publisher published (`queue`),
 * of an Instagram post matched to it (`detected`), or of a link the owner
 * pastes (`manual`).
 */
export type MarkPublishedOffer = { ok: true; by: 'queue' | 'detected' | 'manual' } | Refusal

export interface PostOffers {
  approve: Offer
  returnToDraft: Offer
  move: MoveOffer
  /** Take a planned post off the calendar, back to the drafts. */
  unplan: Offer
  publish: PublishOffer
  unschedule: Offer
  markPublished: MarkPublishedOffer
  /** Export the slides to post by hand. */
  export: Offer
}

/** What an undated candidate offers: the planning changes. */
export type CandidateOffers = Pick<PostOffers, 'approve' | 'returnToDraft' | 'move'>

/** The planning changes PlanControls renders. */
export type PlanOffers = CandidateOffers & { unplan?: Offer }

/** A post with nothing rendered: the next step and the refusals of what needs its files. */
export const NOT_RENDERED = 'Not rendered: render it in ReelForge.'

/** The start of every message about a missing queue: what the owner does first. */
export const CONNECT_QUEUE = 'Connect the queue in Settings'

/** Why a post cannot go on a day before today, on the calendar and in the planning routes. */
export const PAST_DAY_REFUSAL = 'Choose today or a later day: a post cannot go on a day that has passed.'

/** The past-day rule, the one place it is written: a day before today is refused. */
export function dayRefusal(day: string, today: string): string | undefined {
  return day < today ? PAST_DAY_REFUSAL : undefined
}
