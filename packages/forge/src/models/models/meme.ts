/**
 * The meme model (`"format": "meme"`): one image, the picture of copy.json with the setup above
 * it. The image post is the meme alone; the reel adds the closing block. A meme has no facts:
 * everything is in copy.json, the picture next to it.
 */

import { pypath } from '../../project/index.ts'
import { check, problemsOf } from '../blocks/block.ts'
import { get, item, merged, str, type PyDict } from '../py.ts'
import { captionProblems } from '../rules.ts'
import { hookText, Research } from '../texts.ts'
import type { Scope } from '../scope.ts'
import { closing, model, notBeside, require, stopOn } from './model.ts'

export const FORMAT = 'meme'
/** The setup, the punchline (the hook) and the picture that carries them, in copy.json. */
export const FIELDS = ['name', 'setup', 'hook', 'image', 'caption'] as const
/** The setup of a meme is the title of its image block: the messages call it as copy.json does. */
export const SETUP: Readonly<Record<string, string>> = { title: 'setup' }

/** The slide of a meme: one image, the picture of copy.json with the setup on the line above. */
export function memeImage(post: PyDict): PyDict {
  return new Map([
    ['kind', 'image'],
    ['image', get(post, 'image', '')!],
    ['title', get(post, 'setup', '')!],
  ])
}

export function memeSlides(post: PyDict): PyDict[] {
  return [memeImage(post)]
}

/** A meme, from its folder `saved`: everything is in copy.json, the picture next to it. */
export function compose(cf: string, saved: string, copy: PyDict, scope: Scope): PyDict {
  require(cf, copy, FIELDS, scope)
  const [slide] = memeSlides(copy)
  const found = [...problems(slide!, scope), ...captionProblems(item(copy, 'caption'), null, scope)]
  const image = pypath.join(saved, str(item(copy, 'image')))
  stopOn(copy, found.length ? found : notBeside(saved, [image]))
  return merged(copy, { hook_text: hookText(item(copy, 'hook')), images: [image] })
}

/** The rules of the meme: those of its image block, with the setup named as copy.json names it.
 * A meme carries no facts: no research to check a figure against. */
export function problems(slide: PyDict, scope: Scope): string[] {
  return problemsOf(scope.catalog.get(item(slide, 'kind')), slide, check(scope, 'the image', new Research(), { names: SETUP }))
}

/** The image post is the meme alone: the carousel is one slide, without the closing. */
export const MODEL = model({
  name: FORMAT,
  carousel: memeSlides,
  reel: (post, scope) => [...memeSlides(post), ...closing(scope)],
  compose,
  kinds: ['image'],
  image: memeImage,
})
