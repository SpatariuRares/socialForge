/**
 * Immagine («image»): a full-width image (a meme, an illustration), with no card and no cut-out
 * presenter, with the title on one line above. Any lettering is already in the image. As the
 * first slide of an explainer it is the cover, in place of `cover`: the post tag (`tag_hook`)
 * small, with the brand, and in the carousel the swipe hint at the bottom. In the reel it stays 4
 * seconds. The image can be animated, a GIF or an MP4: the stills show its first frame.
 */

import { get, item, iter, len, truthy, type Py, type PyDict } from '../py.ts'
import { tooLong, unknownNumbers } from '../texts.ts'
import { block, escape, fixedText, ILLUSTRATIONS, IMAGE_HAS_PRESENTER, imageProblems, shownImage, slots, withTheme, type Check, type Fill } from './block.ts'

/** The title fits on one line, in the carousel and in the reel: at most 5 words and 20
 * characters. */
export const WORDS: Readonly<Record<string, number>> = { tag: 3, title: 5 }
export const TITLE_CHARS = 20
/** Only the image, the title and the tag: no text, list, figure, caption or pose. */
export const FIELDS = ['kind', 'image', 'title', 'tag', IMAGE_HAS_PRESENTER] as const
export const SECONDS = 4n
/** The sample image of the fragments, and the swipe hint, which only the cover has. */
export const SAMPLE = `${ILLUSTRATIONS}/meme.png`
export const COVER_ONLY = /[ \t]*<!-- cover -->[\s\S]*?<!-- \/cover -->\n?/g

/** The rules of an image: the file (`image`) and the title, on one line, the optional tag,
 * figures in the title only from the research facts, and no other field. */
export function imageSlideProblems(slide: PyDict, check: Check): string[] {
  const where = check.where
  const missing = ['image', 'title'].filter((name) => !truthy(get(slide, name))).map((name) => check.name(name))
  if (missing.length) return [`${where}: ${missing.join(', ')} missing`]
  const problems = [...tooLong(slide, where, WORDS, check.names), ...imageProblems(slide, where, true)]
  if (len(item(slide, 'title')) > TITLE_CHARS) problems.push(`${where}: «${check.name('title')}» over ${TITLE_CHARS} characters, it does not fit a line`)
  const extra = (iter(slide) as string[]).filter((name) => !(FIELDS as readonly string[]).includes(name))
  if (extra.length) problems.push(`${where}: «image» shows only the image and the title, without ${extra.join(', ')}`)
  const unknown = unknownNumbers(slide, check.research)
  if (unknown.length) problems.push(`${where}: ${unknown.join(', ')} is not in the research facts`)
  return problems
}

/** The tag of an image or a 3D scene: the slide's or, on the cover, the post's (`tag_hook`, or
 * the default one of the content language); without, none. */
export function coverTag(slide: PyDict, fill: Fill): Py {
  const cover = get(slide, 'cover', false)
  const own = get(slide, 'tag')
  if (truthy(own)) return own!
  return truthy(cover) ? get(fill.post, 'tag_hook', fixedText(fill.scope, 'tag_hook'))! : ''
}

/** The swipe hint kept on the cover, removed elsewhere. */
export function coverOnly(source: string, slide: PyDict): string {
  if (truthy(get(slide, 'cover', false))) return source.replaceAll('<!-- cover -->', '').replaceAll('<!-- /cover -->', '')
  return source.replace(COVER_ONLY, '')
}

/** The image in the fragment, with the title and the background. */
export function fill(source: string, slide: PyDict, fill: Fill): string {
  const shown = new Map(slide)
  shown.set('tag', coverTag(slide, fill))
  const written = withTheme(slots(source, shown, fill.scope), slide).replaceAll(SAMPLE, `${ILLUSTRATIONS}/${escape(shownImage(item(slide, 'image')))}`)
  return coverOnly(written, slide)
}

export const BLOCK = block({
  name: 'image',
  opens: true,
  check: imageSlideProblems,
  fill,
  seconds: () => SECONDS,
})
