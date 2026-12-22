/**
 * The seam with the render, which is not in this package: packages/content's Renderer, whose
 * `prepare` (ReelForge's render.prepare, `fill`) writes the projects of the formats of a post in
 * <out>/<post>/<format>/ and prints each folder, with what compose adds to it. `sync` and
 * `reference` prepare the example posts through it; `reference` asks for the stand-in brand pack
 * (its fonts replaced), no music and nothing printed. `three preview` asks the render for the
 * still of one model. The render package will implement it; the command line has none and stops
 * when it is needed.
 */

import type { Renderer as ContentRenderer } from '@social-forge/content'
import type { PyDict, Scope } from '@social-forge/models'
import type { Brand } from '@social-forge/project'
import { postFormats } from '@social-forge/content'
import { ComposeError } from './errors.ts'

/** What compose asks of a prepare besides the post: `brand`, the brand pack to use instead of
 * the project's (the reference's stand-in fonts); `music: false`, a silent reel; `quiet`, print
 * nothing. A Renderer that ignores them prepares as `fill` does. */
export interface PrepareOptions {
  brand?: Brand
  music?: boolean
  quiet?: boolean
}

export interface Renderer extends ContentRenderer {
  prepare(cf: string, content: string, out: string, formats: readonly string[], options?: PrepareOptions): void | Promise<void>
  /** A still of the Three.js model `model` with `controls` (checked against the catalog; its
   * defaults for the others) in the project folder `project`: the PNG it wrote (ReelForge's
   * hyperframes.three_preview). */
  threePreview?(project: string, model: string, controls: PyDict): string | Promise<string>
}

const missing = (what: string): ComposeError => new ComposeError(`${what}: the render is not in forge-compose: give a Renderer`)

/** The renderer of a command line without the render: it stops when a render is needed. */
export const NO_RENDERER: Renderer = {
  prepare(cf) {
    throw missing(cf)
  },
  render(cf) {
    throw missing(cf)
  },
  threePreview(_project, model) {
    throw missing(model)
  },
}

/** The formats a prepare without them takes (render.prepare: post_formats.required). */
export function requiredFormats(cf: string, content: string, scope: Scope): string[] {
  return postFormats.required(cf, content, scope.config)
}
