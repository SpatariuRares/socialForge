/**
 * The rules the engine checks before composing that are not about one model (ReelForge's
 * rules.py): the neighbouring backgrounds, the caption, the slide limit and the reel cover. Those
 * of each slide come from its block, those of a model from its module.
 */

import { casefold, equal, get, hashable, isDict, isList, item, iter, len, lower, PyException, sorted, str, strip, text, truthy, type Py, type PyDict } from './py.ts'
import { EMOJI, HASHTAG } from './texts.ts'
import type { Scope } from './scope.ts'

/** The Instagram limit for a carousel. */
export const MAX_SLIDES = 10
/** The Instagram limits for the caption: beyond them, the post does not go out. */
export const MAX_CAPTION_CHARS = 2200
export const MAX_HASHTAGS = 30
/** The wipe between two scenes of the reel, in seconds. */
export const WIPE = 0.5
/** The reel cover: the last instant of the first scene before the wipe, with a frame and a half
 * of margin. */
export const COVER_MARGIN = 0.05

/** The background of each slide: the one of copy.json, the fixed one of the block or the first
 * of its preferred ones that differs from the slide before and the slide after. */
export function slideThemes(slides: readonly Py[], scope: Scope): Py[] {
  const themes: Py[] = []
  const fixed = (slide: Py | undefined): Py | undefined => {
    const own = get(slide, 'theme')
    return truthy(own) ? own : scope.catalog.get(item(slide, 'kind')).theme
  }
  slides.forEach((slide, n) => {
    let theme = fixed(slide)
    if (theme === null || theme === undefined) {
      const after = n + 1 < slides.length ? slides[n + 1] : new Map()
      const taken = [themes.length ? themes[themes.length - 1] : null, truthy(get(after, 'theme')) ? get(after, 'theme') : truthy(after) ? scope.catalog.get(item(after, 'kind')).theme : null]
      for (const value of taken) hashable(value, 'set element')
      const found = scope.catalog.get(item(slide, 'kind')).themes.find((candidate) => !taken.some((other) => equal(other ?? null, candidate)))
      if (found === undefined) throw new PyException('StopIteration', '')
      theme = found
    }
    themes.push(theme)
  })
  return themes
}

/** The moment of the reel cover, in milliseconds, with the first scene lasting `firstScene`
 * seconds. */
export function coverMs(firstScene: number | bigint): bigint {
  const value = (Number(firstScene) - WIPE / 2 - COVER_MARGIN) * 1000
  const floor = Math.floor(value)
  const rest = value - floor
  return BigInt(rest > 0.5 || (rest === 0.5 && floor % 2 !== 0) ? floor + 1 : floor)
}

/** The phrases to avoid of the brand pack (`texts.avoid`) the text contains, ignoring case. */
export function stale(said: string, scope: Scope): string[] {
  const folded = lower(said)
  return scope.texts.avoid.filter((phrase) => folded.includes(phrase))
}

/** Why the caption cannot go out: empty, too long or with too many hashtags for Instagram, a
 * phrase to avoid, an emoji if the brand pack wants none, a named inspiration, and the extra
 * rules of the brand pack (`captionRules` of the scope) on the facts of the post (`facts`,
 * facts.json; none for a text without a post). */
export function captionProblems(caption: Py | undefined, facts: Py | null, scope: Scope): string[] {
  if (!strip(text(caption, 'strip'))) return ['the caption is empty']
  const said = caption as string
  const problems = stale(said, scope).map((phrase) => `the caption says «${phrase}», to avoid`)
  const emoji = [...said.matchAll(EMOJI)].map((found) => found[0])
  if (!scope.texts.emoji && emoji.length) problems.push(`the caption has emoji (${emoji.join(' ')}), the brand pack does not`)
  if (len(said) > MAX_CAPTION_CHARS) problems.push(`the caption has ${len(said)} characters, more than ${MAX_CAPTION_CHARS} (the Instagram limit)`)
  const tags = [...said.matchAll(HASHTAG)].length
  if (tags > MAX_HASHTAGS) problems.push(`the caption has ${tags} hashtags, more than ${MAX_HASHTAGS} (the Instagram limit)`)
  const known = truthy(facts) ? facts! : new Map()
  for (const url of inspirationMentions(said, known)) problems.push(`the caption names the inspiration of facts.json (${url}): only research is cited`)
  return [...problems, ...(scope.captionRules ? scope.captionRules(said, known as PyDict) : [])]
}

/** The references of facts.json used only as inspiration (`inspiration`): never cited, unlike
 * `research`. */
export function inspiration(facts: Py): PyDict[] {
  const found = get(facts, 'inspiration', [])
  return isList(found) ? found.filter(isDict) : []
}

const escapeRegExp = (said: string): string => said.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** The URLs of the inspiration references `said` names, by URL or by author, ignoring case. */
export function inspirationMentions(said: string, facts: Py): string[] {
  const folded = casefold(said)
  const found: string[] = []
  for (const reference of inspiration(facts)) {
    const url = str(truthy(get(reference, 'url')) ? get(reference, 'url') : '')
    const author = strip(str(truthy(get(reference, 'author')) ? get(reference, 'author') : ''))
    const byAuthor = author !== '' && new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(casefold(author))}(?![\\p{L}\\p{N}_])`, 'u').test(folded)
    if ((url && folded.includes(casefold(url))) || byAuthor) found.push(url)
  }
  return found
}

/** What is wrong in the references of facts.json: an inspiration without its URL, or also among
 * the research, and a slide citing an inspiration as its source. */
export function referenceProblems(facts: Py, slides: readonly Py[]): string[] {
  const found = get(facts, 'inspiration')
  if (found === null || found === undefined) return []
  if (!isList(found)) return ['facts.json: inspiration is a list of references with their url']
  const problems: string[] = []
  found.forEach((reference, n) => {
    if (!isDict(reference) || !strip(str(truthy(get(reference, 'url')) ? get(reference, 'url') : ''))) problems.push(`facts.json: inspiration[${n}].url is missing or not a string`)
  })
  const research = new Set<string>()
  for (const fact of iter(get(facts, 'research', []))) {
    if (!isDict(fact)) continue
    const url = get(fact, 'url')
    hashable(url, 'set element')
    if (typeof url === 'string') research.add(url)
  }
  const urls = new Set(inspiration(facts).filter((reference) => truthy(get(reference, 'url'))).map((reference) => str(get(reference, 'url'))))
  for (const url of sorted([...urls].filter((url) => research.has(url)))) problems.push(`${url} is both research and inspiration in facts.json: keep it in one of them`)
  slides.forEach((slide, n) => {
    const source = get(slide, 'source')
    hashable(source, 'set element')
    if (typeof source === 'string' && urls.has(source)) problems.push(`slide ${n + 1}: the source ${source} is an inspiration of facts.json: only research is cited`)
  })
  return problems
}
