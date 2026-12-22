/**
 * The cover of a post: the art the brand pack's `cover.art` writes into a project, or, without
 * it, the built-in cover (ReelForge's brand._art and the cover part of
 * hyperframes.staged_sources): an empty art.svg, the shape the formats mask the cover with, and
 * cover.css with the size of the hook.
 *
 * `cover.art` is read like `[texts] rules` of packages/content: a name ending in .ts, .js or .mjs
 * is a module of the project (a path from its root), loaded with the loader of packages/models;
 * any other name is a Python module and stops: `cover.art <name> is Python: convert it to .ts`.
 * The module exports `art(project, post, cf, content)`, which ReelForge calls on its Python
 * module: the folder of the Renderer project (its `assets/` is there), the composed post (Python's
 * values: a Map, ints as bigint), the post and the content folder. It writes the files of the art
 * (for HyperFrames, assets/art.svg and assets/cover.css); what it returns is ignored. The format is
 * provisional: it waits for the decision on the modules of the brand pack.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { loadModule, type PyDict, type Scope } from '@social-forge/models'
import { brand, pypath } from '@social-forge/project'
import type { Cover } from './compose.ts'
import { ComposeError } from './errors.ts'

/** The `art` of a `cover.art` module (provisional). */
export type Art = (project: string, post: PyDict, cf: string, content: string) => void | Promise<void>

/** The art of a brand pack without `cover.art`: the formats mask the cover with assets/art.svg,
 * and a missing file is an error of the HyperFrames check. */
export const NO_ART = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>\n'

const MODULE = /\.(ts|js|mjs)$/

/** The `art` function of the `cover.art` module of the brand pack; null without one. Stops on a
 * Python module and on a module without art(). */
export async function coverArt(scope: Scope): Promise<Art | null> {
  const name = scope.brand.art
  if (name === null) return null
  if (!MODULE.test(name)) throw new ComposeError(`cover.art ${name} is Python: convert it to .ts`)
  const module = await loadModule(pypath.join(scope.config.root, name))
  if (typeof module.art !== 'function') throw new brand.BrandError(`${pypath.join(scope.brand.folder, brand.FILE)}: cover.art is «${name}», a module without art()`)
  return module.art as Art
}

/** The cover in the project `project` of `post`: the art of the brand pack, or the built-in
 * cover. Without a cover (a plan made by hand) nothing. */
export async function stageCover(project: string, post: PyDict, cover: Cover | null): Promise<void> {
  if (cover === null) return
  if (cover.art) {
    await cover.art(project, post, cover.cf, cover.content)
    return
  }
  const assets = pypath.join(project, 'assets')
  mkdirSync(assets, { recursive: true })
  writeFileSync(pypath.join(assets, 'art.svg'), NO_ART)
  writeFileSync(pypath.join(assets, 'cover.css'), `:root {\n  --hook-size: ${cover.hookSize}px;\n}\n`)
}
