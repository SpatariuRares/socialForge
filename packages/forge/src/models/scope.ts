/**
 * What the models and the blocks read of the project, in one value passed down instead of
 * ReelForge's process-wide `config.project()`, `brand.current()` and `brand_texts.project()`: the
 * configuration, the brand pack and its texts, the content language, the catalog of the blocks
 * (the built-in ones and the brand pack's) and the brand pack's models. loader.ts opens it from a
 * project; makeScope builds it from values already read.
 */

import type { Brand, Config, Texts } from '../project/index.ts'
import type { language } from '../project/index.ts'
import type { Catalog } from './blocks/block.ts'
import type { ClipProbe } from '../media/montage.ts'
import type { Model } from './models/model.ts'
import type { PyDict } from './py.ts'

/** The extra caption rules of the brand pack (ReelForge's `[texts] rules` modules, Python code
 * that this package does not run): the problems of a caption, given facts.json. */
export type CaptionRules = (caption: string, facts: PyDict) => string[]

export interface Scope {
  readonly config: Config
  readonly brand: Brand
  readonly texts: Texts
  /** The content language of the posts, `page.language`. */
  readonly language: language.Language
  /** The built-in blocks and those of the brand pack. Reading it throws the error of a brand
   * pack block that does not load, as ReelForge stops on first use of its catalog. */
  readonly catalog: Catalog
  /** The models of the brand pack, in the order of their files. Reading it throws the error of a
   * model that does not load, as ReelForge stops when it first needs them. */
  readonly models: readonly Model[]
  /** The caption rules of `[texts] rules`, if the caller supplies them; none by default. */
  readonly captionRules: CaptionRules | null
  /** How a montage reads the clips of its footage while it checks its cuts (ffprobe by default;
   * the tests give their own). */
  readonly clips?: ClipProbe | null
}
