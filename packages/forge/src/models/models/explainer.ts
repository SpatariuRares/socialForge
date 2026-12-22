/**
 * The explainer model (`"format": "explainer"`): a cover, one slide per item of `slides`, the
 * closing block. Carousel and reel are the same sequence. Its fields in copy.json (FIELDS), how
 * it composes (compose), the problems of its slides (problems) and the length of its reel
 * (reelSeconds, within the `reel_seconds` of copy.json).
 */

import { get, item, type Num, type Py, type PyDict } from '../py.ts'
import type { Scope } from '../scope.ts'
import { explained, model, POINT, reelSeconds as lasting, require, slideProblems, withSlides } from './model.ts'

export const FORMAT = 'explainer'
/** An explainer is not about a company: facts.json has only the research, and copy.json has the
 * rest, with the sources in the caption. */
export const FIELDS = ['name', 'hook', 'emoji', 'slides', 'caption', 'reel_seconds'] as const

/** An explainer, from its folder `saved`: it already has everything in copy.json; the facts are
 * only the research, if any. Without a reel among its formats, no reel_seconds. */
export function compose(cf: string, saved: string, copy: PyDict, scope: Scope): PyDict {
  require(cf, copy, FIELDS, scope)
  return withSlides(MODEL, saved, copy, item(copy, 'slides'), get(copy, 'reel_seconds'), scope)
}

/** The rules of the explainer: each slide a block among its own, with the block's rules, then
 * the whole reel within `maxSeconds`. */
export function problems(slides: Py, facts: Py, maxSeconds: Py | null, scope: Scope): string[] {
  return slideProblems(MODEL, slides, facts, maxSeconds, null, scope)
}

/** How long the reel of the explainer lasts: the cover (or the image that makes it), one scene
 * per slide and the closing. */
export function reelSeconds(slides: Py, scope: Scope): Num {
  return lasting(MODEL, new Map([['slides', slides]]), scope)
}

export const MODEL = model({
  name: FORMAT,
  carousel: explained,
  reel: explained,
  compose,
  kinds: [POINT, 'image', 'scene3d'],
  musicAfterCuts: true,
})
