/**
 * The seam with the render, which is not in this package: what `deliver` (and, later, `render`
 * and `fill`) hand to it. ReelForge's render.py `prepare` writes the HyperFrames projects of the
 * formats in <renders>/<post>/ (`fill`) and `render` the media of the pieces it is asked for
 * (post-N.jpg or post-N.mp4, reel.mp4, image.jpg), caption.txt and handoff.json (handoff.write).
 * The render package will implement this interface; the tests give a deterministic fake.
 */

import { ContentError } from './errors.ts'

/** The formats and the caption, the pieces a render is asked for. */
export const CAPTION = 'caption'
export const PARTS: Readonly<Record<string, string>> = {
  reel: 'reel',
  carousel: 'carousel',
  image: 'image',
  caption: CAPTION,
  carosello: 'carousel',
  immagine: 'image',
  didascalia: CAPTION,
}

export interface Renderer {
  /** `fill`: the projects of `formats` (reel, carousel, image) of post `cf` in `out`/`cf`/. */
  prepare(cf: string, content: string, out: string, formats: readonly string[]): void | Promise<void>
  /** The media of `parts` (formats and `caption`) of post `cf` in `out`/`cf`/, with caption.txt
   * for `caption` and handoff.json always. */
  render(cf: string, content: string, out: string, parts: readonly string[]): void | Promise<void>
  /** The engine page of the carousel (ReelForge's formats/carousel/hyperframes/index.html),
   * whose `#root` gives the size of the slides when the filled project has none; null without. */
  readonly carouselTemplate?: string | null
  /** The engine files and folders a render reads (its templates, the blocks and the shared
   * assets): the source fingerprint of a delivery covers them. */
  readonly places?: readonly string[]
}

/** The renderer of a command line without the render: it stops when a render is needed. */
export const NO_RENDERER: Renderer = {
  prepare(cf) {
    throw new ContentError(`${cf}: the render is not in forge-content: render the post with reelforge render ${cf}, or give a Renderer`)
  },
  render(cf) {
    throw new ContentError(`${cf}: the render is not in forge-content: render the post with reelforge render ${cf}, or give a Renderer`)
  },
}
