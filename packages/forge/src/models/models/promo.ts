/**
 * The promo model (`"format": "promo"`): the slides of an explainer whose slides are the offer,
 * the proof and the call to action of copy.json.
 */

import { ModelsError } from '../errors.ts'
import { contains, get, isDict, item, merged, type PyDict } from '../py.ts'
import type { Scope } from '../scope.ts'
import { MODEL as EXPLAINER } from './explainer.ts'
import { explained, model, require, withSlides } from './model.ts'

export const FORMAT = 'promo'
/** The parts of a promotional post in copy.json, in their order: each one a slide. */
export const PARTS = ['offer', 'proof', 'cta'] as const
export const FIELDS = ['name', 'hook', 'emoji', ...PARTS, 'caption', 'reel_seconds'] as const

/** The slides of a promotional post: those of an explainer whose slides are the offer, the proof
 * and the call to action, in that order; a part still missing from an uncomposed copy.json is
 * left out. */
export function promoted(post: PyDict, scope: Scope): PyDict[] {
  return explained(merged(post, { slides: PARTS.filter((part) => contains(post, part)).map((part) => item(post, part)) }), scope)
}

/** A promotional post, from its folder `saved`: like an explainer, its offer, proof and call to
 * action are slides with the rules of the explainer's. */
export function compose(cf: string, saved: string, copy: PyDict, scope: Scope): PyDict {
  require(cf, copy, FIELDS, scope)
  const wrong = PARTS.filter((part) => !isDict(item(copy, part)))
  if (wrong.length) throw new ModelsError(`copy.json of ${cf}: ${wrong.join(', ')} is not a slide (an object)`)
  const slides = PARTS.map((part) => item(copy, part))
  return withSlides(MODEL, saved, copy, slides, get(copy, 'reel_seconds'), scope)
}

export const MODEL = model({
  name: FORMAT,
  carousel: promoted,
  reel: promoted,
  compose,
  kinds: EXPLAINER.kinds,
  musicAfterCuts: true,
})
