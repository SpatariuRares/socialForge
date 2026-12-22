/**
 * The text rules that hold for all blocks (ReelForge's texts.py): the word limit of each field,
 * figures only from the research facts, the sources, and the time to read a text in the reel.
 * The blocks use them in their checks; they do not know the catalog. None of them depends on the
 * content language: words are split on spaces and figures match both «1.200» and «1,200».
 */

import { round } from '@social-forge/pyformat'
import { add, div, equal, get, hashable, item, iter, join, max, min, seconds, split, str, strip, subject, text, type Num, type Py } from './py.ts'

/** The word limit of each field of a slide, the same in all the blocks that have it. */
export const MAX_WORDS: Readonly<Record<string, number>> = { tag: 3, label: 8, text: 25, question: 14, title: 6, caption: 12 }
/** Emoji (and their modifiers): in the graphics the emoji of the topic is a separate sticker. */
export const EMOJI = /[\u{1f000}-\u{1faff}\u2600-\u27bf\ufe0f\u200d]+/gu
/** A hashtag, in the caption and among the fixed ones of the brand pack (Python's `#\w+`). */
export const HASHTAG = /#[\p{L}\p{N}_]+/gu
/** A figure of a text: 3, 1.200, 4,5 (Python's `\d`: any decimal digit). */
export const NUMBER = /\p{Nd}+(?:[.,]\p{Nd}+)*/gu
/** The fields in which a slide can write a figure. */
export const FIGURE_FIELDS = ['tag', 'value', 'label', 'text', 'question', 'title', 'caption'] as const
/** In the reel of a company the hook and the «who» scene stay as long as it takes to read them:
 * 3.5 words per second. */
export const HOOK_WORDS_PER_SECOND = 3.5

/** The hook without the emoji: in the graphics the emoji is a separate sticker. */
export function hookText(hook: Py | undefined): string {
  return strip(subject(hook).replace(EMOJI, ''))
}

/** The fields of the slide over their word limit, each named as `names` calls it, if it does. */
export function tooLong(slide: Py | undefined, where: string, words: Readonly<Record<string, number>>, names: ReadonlyMap<string, string> | Readonly<Record<string, string>> | null = null): string[] {
  const name = (field: string): string => (names instanceof Map ? names.get(field) : names ? (names as Record<string, string>)[field] : undefined) ?? field
  const found: string[] = []
  for (const [field, limit] of Object.entries(words)) {
    if (split(str(get(slide, field, ''))).length > limit) found.push(`${where}: «${name(field)}» over ${limit} words`)
  }
  return found
}

/** The research facts by URL (a dict of Python: any hashable key, found by ==), in the order
 * of their first fact. */
export class Research {
  private readonly entries: [Py, string][] = []

  constructor(entries: Iterable<[Py, string]> = []) {
    for (const [url, fact] of entries) this.set(url, fact)
  }

  private find(url: Py | undefined): number {
    hashable(url)
    return this.entries.findIndex(([known]) => equal(known, url ?? null))
  }

  has(url: Py | undefined): boolean {
    return this.find(url) >= 0
  }

  get(url: Py | undefined): string | undefined {
    const at = this.find(url)
    return at >= 0 ? this.entries[at]![1] : undefined
  }

  set(url: Py, fact: string): void {
    const at = this.find(url)
    if (at >= 0) this.entries[at]![1] = fact
    else this.entries.push([url, fact])
  }

  keys(): Py[] {
    return this.entries.map(([url]) => url)
  }

  values(): string[] {
    return this.entries.map(([, fact]) => fact)
  }

  get size(): number {
    return this.entries.length
  }
}

/** The research facts by URL: those of the same page together, so none gets lost behind the
 * last one. */
export function bySource(facts: Py | undefined): Research {
  const research = new Research()
  for (const fact of iter(facts)) {
    const known = research.get(item(fact, 'url')) ?? ''
    research.set(item(fact, 'url'), strip(`${known} ${str(item(fact, 'fact'))}`))
  }
  return research
}

/** The figures in the texts of a slide that are not in the research facts: in the fact of its
 * source or, if the slide has none, in any of them. */
export function unknownNumbers(slide: Py | undefined, research: Research): string[] {
  const known = research.get(get(slide, 'source')) ?? research.values().join(' ')
  const said = join(' ', [...FIGURE_FIELDS.map((field) => str(get(slide, field, ''))), ...seconds(get(slide, 'items', []))])
  return [...said.matchAll(NUMBER)].map((found) => found[0]).filter((number) => !known.includes(number))
}

/** How long a text of the reel of a company stays on screen, to the tenth of a second. */
export function readingScene(said: Py | undefined, bounds: readonly [Num, Num]): Num {
  const [low, high] = bounds
  const words = split(text(said, 'split')).length
  return min(max(round(add(div(BigInt(words), HOOK_WORDS_PER_SECOND), 1n) as number, 1), low), high)
}
