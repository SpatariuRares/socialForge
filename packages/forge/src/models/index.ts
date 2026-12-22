/**
 * @social-forge/models: the models and the blocks of a ReelForge post, how a post is composed
 * from copy.json and the facts, and the loader of a brand pack's own models and blocks. The
 * stable entry: a brand pack module imports only from here (`@social-forge/models`). The README
 * of contracts/models maps every name of reelforge.api to its name here.
 */

import { config, paths, pyjson, pypath, type Config } from '../project/index.ts'

// The contract of the blocks.
export {
  block,
  blockSeconds,
  Catalog,
  check,
  escape,
  fill,
  fixedText,
  formats,
  ILLUSTRATIONS,
  IMAGE_HAS_PRESENTER,
  imageProblems,
  isAnimated,
  isBlock,
  layoutProblems,
  part,
  problemsOf,
  RENAMED_BLOCKS,
  renamedBlock,
  shownImage,
  slotHtml,
  slots,
  SLOT,
  sound,
  standardFill,
  standardProblems,
  templates,
  THEME_CLASSES,
  unmarked,
  variable,
  withLayout,
  withTheme,
  written,
  type Block,
  type BlockSpec,
  type Check,
  type CheckOptions,
  type Download,
  type Fill,
  type Sound,
  type SoundOptions,
  type Variable,
} from './blocks/block.ts'
export { ENGINE as ENGINE_BLOCKS } from './blocks/index.ts'
export * as image from './blocks/image.ts'
export * as cover from './blocks/cover.ts'
export * as point from './blocks/point.ts'
export * as scene3d from './blocks/scene3d.ts'
export * as who from './blocks/who.ts'

// The contract of the models.
export {
  closing,
  explained,
  firstScene as modelFirstScene,
  imageSlide,
  isModel,
  makesReel,
  model,
  notBeside,
  POINT,
  reelSeconds,
  require as requireFields,
  slideProblems,
  stopOn,
  varietyProblems,
  withSlides,
  LOUDNESS,
  type FootageTrack,
  type Model,
  type ModelSpec,
  type Overlay,
  type OwnReel,
  type ReelPlanner,
} from './models/model.ts'
export { allModels, ENGINE as ENGINE_MODELS, EXPLAINER_MODEL as EXPLAINER, EXPLAINER as EXPLAINER_FORMAT, modelOf } from './models/index.ts'
export { FIELDS as EXPLAINER_FIELDS } from './models/explainer.ts'
export * as explainer from './models/explainer.ts'
export * as meme from './models/meme.ts'
export * as montage from './models/montage.ts'
export * as newsRecap from './models/news-recap.ts'
export * as promo from './models/promo.ts'

// The post.
export { composed, composedIn, firstScene } from './content.ts'
export { captionProblems, coverMs, MAX_SLIDES, referenceProblems, slideThemes, WIPE } from './rules.ts'
export { bySource, hookText, MAX_WORDS, readingScene, Research, tooLong, unknownNumbers } from './texts.ts'
export { hookSize } from './assets.ts'
export * as postFormats from './post-formats.ts'
export * as words from './words.ts'
export type { CaptionGroup, Word } from './words.ts'

// The project, the Scope and the loader.
export { catalogOf, loadBlocks, loadModels, loadModule, makeScope, openScope, type OpenOptions, type Warn, type ScopeValues } from './loader.ts'
export type { CaptionRules, Scope } from './scope.ts'
export { ModelsError } from './errors.ts'
export { PyException } from './py.ts'
export * as py from './py.ts'
export type { Num, Py, PyDict } from './py.ts'
export { hostname, site, urlsplit } from './url.ts'

/** The configuration of reelforge.toml, found from `start` (ReelForge's project()); ConfigError
 * if missing or wrong. */
export function project(start: string = process.cwd()): Config {
  return config.load(start)
}

/** The folder of the post `cf`, inside the folder of its state (ReelForge's post_folder). */
export const postFolder = paths.postFolder
/** The folders of all the posts, of every state (ReelForge's post_folders). */
export const postFolders = paths.postFolders
/** The text as a folder or file name (ReelForge's slug). */
export const slug = paths.slug

/** json.loads(text), with Python's int and float apart and its error messages. */
export const jsonLoads = pyjson.loads
export { readJson } from './files.ts'
/** Path(base) / part, as Python joins paths. */
export const joinPath = pypath.join
