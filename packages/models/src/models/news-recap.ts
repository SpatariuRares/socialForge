/**
 * The news-recap model (`"format": "news-recap"`): the slides of an explainer whose slides are
 * the news items of copy.json (`news`, ITEMS of them), each a headline, one line and its source.
 * Carousel and reel are the same sequence: the reel is as long as its news.
 */

import { ModelsError } from '../errors.ts'
import { attributeError, get, isDict, item, iter, len, merged, str, truthy, type Py, type PyDict } from '../py.ts'
import { hostname } from '../url.ts'
import type { Scope } from '../scope.ts'
import { MODEL as EXPLAINER } from './explainer.ts'
import { explained, model, require, withSlides } from './model.ts'

export const FORMAT = 'news-recap'
/** How many news items a recap has, at least and at most: a week's best. */
export const ITEMS = [3, 5] as const
export const FIELDS = ['name', 'hook', 'emoji', 'news', 'caption'] as const
/** What every news item has: the headline, one line, and its source among the research facts. */
export const ITEM_FIELDS = ['headline', 'line', 'source'] as const

/** The slide of a news item: a point with the headline as title, the line as text and the
 * source, tagged with the site of the source unless the item picks its own tag. */
export function newsSlide(news: Py): PyDict {
  if (!isDict(news)) throw attributeError(news, 'items')
  const host = hostname(str(get(news, 'source', '')))
  const site = truthy(host) ? host! : ''
  const slide = new Map([...news].filter(([key]) => !['headline', 'line', 'kind'].includes(key)))
  return merged({ tag: site.startsWith('www.') ? site.slice(4) : site }, slide, { title: get(news, 'headline', '')!, text: get(news, 'line', '')! })
}

/** The slides of a news recap: the cover, one per news item, then the closing block. */
export function recapped(post: PyDict, scope: Scope): PyDict[] {
  return explained(merged(post, { slides: iter(get(post, 'news', [])).map(newsSlide) }), scope)
}

/** A news recap, from its folder `saved`: ITEMS news items, each with its ITEM_FIELDS, whose
 * slides follow the rules of the explainer's. */
export function compose(cf: string, saved: string, copy: PyDict, scope: Scope): PyDict {
  require(cf, copy, FIELDS, scope)
  const [low, high] = ITEMS
  const news = item(copy, 'news')
  if (!Array.isArray(news)) throw new ModelsError(`copy.json of ${cf}: «news» is not a list of news items`)
  const count = len(news)
  if (!(low <= count && count <= high)) throw new ModelsError(`copy.json of ${cf}: «news» has ${count} news items, a news recap has ${low} to ${high}`)
  const found = problems(news)
  if (found.length) throw new ModelsError(found.map((problem) => `copy.json of ${cf}: ${problem}`).join('\n'))
  return withSlides(MODEL, saved, copy, news.map(newsSlide), null, scope)
}

/** The rules of the news items before they become slides: each one an object with its
 * ITEM_FIELDS, the source a text. */
export function problems(news: readonly Py[]): string[] {
  const found: string[] = []
  news.forEach((entry, index) => {
    const n = index + 1
    if (!isDict(entry)) {
      found.push(`news ${n}: not a news item (an object)`)
      return
    }
    const where = `news ${n} (${str(get(entry, 'headline', ''))})`
    const missing = ITEM_FIELDS.filter((field) => !truthy(get(entry, field))).map((field) => `«${field}»`)
    if (missing.length) found.push(`${where}: ${missing.join(', ')} missing, every news item has a headline, one line and its source in facts.json`)
    else if (typeof item(entry, 'source') !== 'string') found.push(`${where}: «source» is not a text, every news item has its source, the URL of a research fact in facts.json`)
  })
  return found
}

export const MODEL = model({
  name: FORMAT,
  carousel: recapped,
  reel: recapped,
  compose,
  kinds: EXPLAINER.kinds,
  musicAfterCuts: true,
})
