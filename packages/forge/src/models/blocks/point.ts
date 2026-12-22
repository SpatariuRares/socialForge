/**
 * Punto («point»): a slide of an explainer. A tag, a title and the card with a single content (a
 * text, a list, a research figure or an illustration), with the presenter beside it in the
 * carousel and below it in the reel, in a pose or a half-length expression. In the reel it stays
 * long enough to be read.
 *
 * The presenter options: the pose (`pose`), the side (`side`; if missing the model picks it) and
 * whether she is there (`presenter`, yes if missing). An illustration that already has her inside
 * (`image_has_presenter`) wants `"presenter": false`.
 */

import { brand, py } from '../../project/index.ts'
import { add, contains, div, equal, get, item, join, len, max, min, PyException, repr, roundInt, seconds as rowsOf, split, str, truthy, type Num, type PyDict } from '../py.ts'
import { MAX_WORDS, tooLong, unknownNumbers } from '../texts.ts'
import type { Scope } from '../scope.ts'
import { block, IMAGE_HAS_PRESENTER, imageProblems, PRESENTER_IMAGE, slots, withTheme, type Check, type Fill } from './block.ts'

/** A single content per slide: the illustration is a file of the post folder. */
export const CONTENTS = ['text', 'items', 'value', 'image'] as const
export const FIGURE_CHARS = 6
export const WORDS: Readonly<Record<string, number>> = Object.fromEntries(['tag', 'title', 'label', 'caption'].map((field) => [field, MAX_WORDS[field]!]))
/** In the reel one scene per point: one second for the entrance, then 6 words per second, from 4
 * to 9 seconds. */
export const SCENE_LEAD = 1n
export const WORDS_PER_SECOND = 6n
export const SCENE_SECONDS = [4n, 9n] as const
/** The presenter to the right of the card or, with `side` «sinistra», to the left. */
export const LEFT = 'sinistra'
export const SIDES = ['destra', LEFT] as const
/** The cover and closing roles, whose poses a point does not take. */
export const FIXED_ROLES = ['greet', 'celebrate'] as const
/** The presenter in the fragments, which a slide without her removes. */
export const PRESENTER: Readonly<Record<string, RegExp>> = {
  carousel: /\n\s*<img [^>]*class="presenter"[^>]*>/,
  reel: /\n\s*<div [^>]*class="presenter"[^>]*><img [^>]*><\/div>/,
}

/** The cover and closing poses of the presenter. */
export function fixedPoses(presenter: brand.Presenter): string[] {
  return FIXED_ROLES.filter((role) => presenter.roles.has(role)).map((role) => presenter.roles.get(role)!)
}

/** Whether the slide shows the cut-out presenter: yes, if the brand pack has one and the slide
 * does not say `"presenter": false`. */
export function hasPresenter(slide: PyDict, scope: Scope): boolean {
  return scope.brand.presenter !== null && !(get(slide, 'presenter', true) === false)
}

/** The time to read a point, in whole seconds. */
export function readingSeconds(slide: PyDict): bigint {
  const said = [item(slide, 'title'), ...['text', 'value', 'label', 'caption'].map((field) => str(get(slide, field, '')))]
  const words = split(join(' ', [...said, ...rowsOf(get(slide, 'items', []))])).length
  return roundInt(add(SCENE_LEAD, div(BigInt(words), WORDS_PER_SECOND)))
}

/** How long a point stays on screen in the reel: the time to read it, from 4 to 9 seconds. */
export function sceneSeconds(slide: PyDict): Num {
  const [low, high] = SCENE_SECONDS
  return min(max(readingSeconds(slide), low), high)
}

/** The rules of a point: tag, title and pose (if the presenter is there), then a single content;
 * the word limit, figures only from the research facts, the time to read it in the reel, the
 * presenter options, shown only once, and a pose that exists, not the cover and closing ones nor
 * the one of the point before. */
export function pointProblems(slide: PyDict, check: Check): string[] {
  const where = check.where
  const scope = check.scope
  const shown = hasPresenter(slide, scope)
  const required = shown ? ['tag', 'title', 'pose'] : ['tag', 'title']
  const missing = required.filter((name) => !truthy(get(slide, name)))
  const contents = CONTENTS.filter((name) => contains(slide, name))
  if (contents.length !== 1) missing.push('a single content among text, items, value and image')
  else if (contents[0] === 'value') missing.push(...['label', 'source'].filter((name) => !truthy(get(slide, name))))
  if (missing.length) return [`${where}: ${missing.join(', ')} missing`]
  const problems = [...tooLong(slide, where, WORDS), ...presenterProblems(slide, where, scope)]
  if (contains(slide, 'image')) problems.push(...imageProblems(slide, where))
  if (contains(slide, 'value') && len(item(slide, 'value')) > FIGURE_CHARS) problems.push(`${where}: «value» over ${FIGURE_CHARS} characters`)
  if (contains(slide, 'source') && !check.research.has(item(slide, 'source'))) return [...problems, `${where}: the source is not among the research facts in facts.json`]
  const unknown = unknownNumbers(slide, check.research)
  if (unknown.length) problems.push(`${where}: ${unknown.join(', ')} is not in the research facts`)
  if (readingSeconds(slide) > SCENE_SECONDS[1]) problems.push(`${where}: in the reel it cannot be read in ${SCENE_SECONDS[1]} seconds`)
  const presenter = scope.brand.presenter
  if (presenter === null && contains(slide, 'pose')) problems.push(`${where}: the brand pack has no presenter, remove «pose»`)
  if (!shown || presenter === null) return problems
  const pose = item(slide, 'pose')
  if (py.within(pose, fixedPoses(presenter))) problems.push(`${where}: «${str(pose)}» belongs to the cover and the closing`)
  else if (!py.within(pose, [...presenter.poses, ...brand.expressions(presenter)])) problems.push(`${where}: «${str(pose)}» is neither a pose nor an expression`)
  if (check.previous && truthy(check.previous) && equal(pose, get(check.previous, 'pose'))) problems.push(`${where}: the same pose as the slide before`)
  return problems
}

/** The presenter options: `presenter` true or false, `side` one of the two sides, and never
 * twice in the slide, cut out beside the card and inside the illustration. */
export function presenterProblems(slide: PyDict, where: string, scope: Scope): string[] {
  const problems: string[] = []
  if (!py.within(get(slide, 'presenter', true), [true, false])) problems.push(`${where}: «presenter» is true or false`)
  if (contains(slide, 'side') && !py.within(item(slide, 'side'), [...SIDES])) problems.push(`${where}: «side» is ${SIDES.join(' or ')}`)
  if (truthy(get(slide, IMAGE_HAS_PRESENTER)) && !contains(slide, 'image')) problems.push(`${where}: «${IMAGE_HAS_PRESENTER}» only works with «image»`)
  else if (truthy(get(slide, IMAGE_HAS_PRESENTER)) && hasPresenter(slide, scope)) {
    problems.push(`${where}: the presenter is already in the image and a slide shows her only once: write "presenter": false`)
  }
  return problems
}

/** The point in the fragment: the texts, the background, the pose and the side of the presenter;
 * a half-length expression sits below the card in the carousel and on the bottom edge in the
 * reel. Without the presenter the card takes the whole width. */
export function fill(source: string, slide: PyDict, fill: Fill): string {
  const scope = fill.scope
  let written = withTheme(slots(source, slide, scope), slide)
  if (!hasPresenter(slide, scope)) {
    const presenter = PRESENTER[fill.format]
    if (!presenter) throw new PyException('KeyError', repr(fill.format))
    return written.replace(presenter, '')
  }
  const pose = str(item(slide, 'pose'))
  written = written.replace(PRESENTER_IMAGE, () => `assets/presenter/${pose}.png`)
  const left = equal(get(slide, 'side'), LEFT)
  const bust = py.within(item(slide, 'pose'), brand.expressions(scope.brand.presenter!))
  if (fill.format === 'carousel') {
    const stage = `stage${left ? ' stage--left' : ''}${bust ? ' stage--bust' : ''}`
    return written.replaceAll('class="stage"', `class="${stage}"`)
  }
  const presenter = `presenter${left ? ' presenter--left' : ''}${bust ? ' presenter--bust' : ''}`
  return written.replaceAll('class="presenter"', `class="${presenter}"`)
}

export const BLOCK = block({
  name: 'point',
  check: pointProblems,
  fill,
  seconds: (slide) => sceneSeconds(slide),
})
