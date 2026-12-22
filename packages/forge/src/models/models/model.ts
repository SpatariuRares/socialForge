/**
 * The Model contract every model fulfils, built in or of a brand pack (ReelForge's
 * models/model.py), and the helpers the built-in models share: the slides of an explainer
 * (explained), also those of the promo and news-recap models; the rules of the models built like
 * it (require, withSlides, slideProblems) and the check of the slides every model stops on
 * (stopOn, notBeside).
 */

import { pypath } from '../../project/index.ts'
import { readJson } from '../files.ts'
import { ModelsError } from '../errors.ts'
import { blockSeconds, check, isRenamed, problemsOf, renamedBlock } from '../blocks/block.ts'
import * as postFormats from '../post-formats.ts'
import { compare, contains, dict, get, item, iter, mapping, merged, PyException, shown, sorted, str, sum, truthy, type Num, type Py, type PyDict } from '../py.ts'
import { captionProblems, COVER_MARGIN, referenceProblems, WIPE } from '../rules.ts'
import { bySource, hookText } from '../texts.ts'
import type { Scope } from '../scope.ts'
import type { CaptionGroup } from '../words.ts'
import { round } from '../../util/pyformat.ts'

/** The block of a slide of an explainer that does not pick one (`kind`). */
export const POINT = 'point'
/** The backgrounds of the slides of an explainer, in turn, and the side of the presenter,
 * alternating; the cover always on lime. */
export const POINT_THEMES = ['chiaro', 'nero', 'tenue'] as const
export const SIDES = ['destra', 'sinistra'] as const
export const COVER_THEME = 'lime'
export const REEL_SECONDS = 'reel_seconds'

const MODEL = Symbol.for('@social-forge/models.Model')

export type Slides = (post: PyDict, scope: Scope) => PyDict[]
export type Compose = (cf: string, saved: string, copy: PyDict, scope: Scope) => PyDict

/** The social level of a reel, in integrated LUFS (packages/forge/src/media's loudness.TARGET):
 * the level of every model that does not declare its own. */
export const LOUDNESS = -15.0

/** The author's footage under the whole reel of a montage: the absolute source of the assembled
 * video, from 0 for `seconds`, and whether its own sound plays (not when the reel has a
 * Voiceover: the cleaned voice of the same cuts). */
export interface FootageTrack {
  src: string
  seconds: number
  audio: boolean
}

/** Something shown over the footage for a while: its `kind` (`opener`, `panel`, `card`), when it
 * starts and how long it lasts, in seconds of the reel, and what it shows (`fields`: the file name
 * of an image among the sources, its zoom, the site of its source, the levels of the bars of the
 * opener). */
export interface Overlay {
  kind: string
  start: number
  seconds: number
  fields: PyDict
}

/** The reel a model builds itself, in place of one scene per block (a montage of the author's
 * footage): the footage under it, the Voiceover (voice.wav, absolute, and how long it lasts), how
 * long the reel lasts, the overlays, the caption groups and the moment of its cover, all on the
 * cut timeline. packages/forge/src/compose makes it a reel Scene Plan. */
export interface OwnReel {
  footage: FootageTrack
  voice: { src: string; seconds: number }
  seconds: number
  overlays: Overlay[]
  captions: CaptionGroup[]
  cover: number
}

/** Builds the reel of the post `cf` (composed as `post`, its folder in `content`) from the
 * renders folder `out`, relative paths made absolute from `cwd`. */
export type ReelPlanner = (cf: string, post: PyDict, content: string, out: string, scope: Scope, cwd: string) => OwnReel

/** A model: how a post becomes the slides of its carousel and the scenes of its reel. */
export interface Model {
  readonly [MODEL]: true
  readonly name: string
  /** The slides of the carousel and the scenes of the reel, from the composed post. */
  readonly carousel: Slides
  readonly reel: Slides
  /** The post composed from copy.json (`copy`) and the facts of the post folder (`saved`); stops
   * (ModelsError) with the rules that do not hold. */
  readonly compose: Compose
  /** The blocks the slides of copy.json can pick, in the order of the messages. */
  readonly kinds: readonly string[]
  /** In the reel, the music mixes after the whooshes of the cuts instead of before them. */
  readonly musicAfterCuts: boolean
  /** The slide of a standalone image; without one, the first carousel slide. */
  readonly image: ((post: PyDict, scope: Scope) => PyDict) | null
  /** The level of its reel, in integrated LUFS: the social level (LOUDNESS) by default. */
  readonly loudness: number
  /** The reel the model builds itself (a montage of the author's footage), in place of one scene
   * per block; and the moment of its cover from copy.json, in seconds, in place of the end of the
   * first scene. */
  readonly reelPlan: ReelPlanner | null
  readonly cover: ((copy: PyDict) => number) | null
}

export type ModelSpec = Pick<Model, 'name' | 'carousel' | 'reel' | 'compose'> & Partial<Pick<Model, 'kinds' | 'musicAfterCuts' | 'image' | 'loudness' | 'reelPlan' | 'cover'>>

/** The fields a brand pack model of before the Renderer boundary may still pass, with what to do
 * instead. */
export const REMOVED: Readonly<Record<string, string>> = {
  music_track: 'drop it, and write music_after_cuts=True if the music was on a track above that of the cuts (the explainer\'s 4)',
  cut_track: "drop it, the Renderer places the cuts' whooshes",
}
const CAMEL_REMOVED: Readonly<Record<string, string>> = { musicTrack: 'music_track', cutTrack: 'cut_track' }
const FIELDS = ['name', 'carousel', 'reel', 'compose', 'kinds', 'musicAfterCuts', 'image', 'loudness', 'reelPlan', 'cover']

/** A field of Model that is gone: the loader says what to do instead, naming the file. */
export class RemovedField extends Error {
  readonly field: string
  constructor(field: string) {
    super(`Model(${field}=…) is the old style, ${field} is gone: ${REMOVED[field]}`)
    this.field = field
    this.name = 'RemovedField'
  }
}

/** Model(name, carousel, reel, compose, kinds=(), music_after_cuts=False, image=None,
 * loudness=TARGET, reel_plan=None, cover=None). A copy of another model is
 * `model({ ...other, name, compose, kinds })`. */
export function model(spec: ModelSpec): Model {
  for (const name of Object.keys(spec)) {
    if (Object.hasOwn(REMOVED, name)) throw new RemovedField(name)
    if (Object.hasOwn(CAMEL_REMOVED, name)) throw new RemovedField(CAMEL_REMOVED[name]!)
    if (!FIELDS.includes(name)) throw new ModelsError(`Model(${name}=…): Model has no field ${name}`)
  }
  return {
    [MODEL]: true,
    name: spec.name,
    carousel: spec.carousel,
    reel: spec.reel,
    compose: spec.compose,
    kinds: spec.kinds ?? [],
    musicAfterCuts: spec.musicAfterCuts ?? false,
    image: spec.image ?? null,
    loudness: spec.loudness ?? LOUDNESS,
    reelPlan: spec.reelPlan ?? null,
    cover: spec.cover ?? null,
  }
}

/** Whether `value` is a Model, made by `model()` of any copy of this package. */
export function isModel(value: unknown): value is Model {
  return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[MODEL] === true
}

/** The slide of a standalone image: the model's, or its first carousel slide. */
export function imageSlide(model: Model, post: PyDict, scope: Scope): PyDict {
  const slide = model.image !== null ? model.image(post, scope) : model.carousel(post, scope)[0]
  if (!truthy(slide)) throw new ModelsError(`${model.name}: the model does not produce a slide for image`)
  return slide!
}

/** How long the reel lasts: the sum of its scenes. */
export function reelSeconds(model: Model, post: PyDict, scope: Scope): Num {
  return sum(model.reel(post, scope).map((scene) => blockSeconds(scope.catalog.get(item(scene, 'kind')), scene, post, scope)))
}

/** How long the first scene of the reel lasts, from copy.json even uncomposed: it asks its
 * block, with the hook without emoji (empty, if copy.json has none). A model with its own cover
 * (a montage): the first scene that puts the cover at that moment (coverMs). */
export function firstScene(model: Model, copy: PyDict, scope: Scope): Num {
  if (model.cover !== null) return round(model.cover(copy) + WIPE / 2 + COVER_MARGIN, 3)
  const post = merged(copy, { hook_text: hookText(get(copy, 'hook', '')) })
  const scenes = model.reel(post, scope)
  if (!scenes.length) throw new PyException('IndexError', 'list index out of range')
  const scene = scenes[0]!
  return blockSeconds(scope.catalog.get(item(scene, 'kind')), scene, post, scope)
}

/** The closing block of the brand pack, as the last slide or scene: none without one. */
export function closing(scope: Scope): PyDict[] {
  const block = scope.brand.closing
  return block ? [new Map([['kind', block]])] : []
}

/** The slides of an explainer: the cover, one per item of `slides` in copy.json (a point, if it
 * does not pick another block), with the backgrounds in turn and the presenter right and left if
 * the slide does not pick the side, and the closing block of the brand pack, if it has one. A
 * first slide of a block that can open the post (an image) is the cover, on lime. */
export function explained(post: PyDict, scope: Scope): PyDict[] {
  const slides = iter(get(post, 'slides', [])).map((slide) => merged({ kind: POINT }, mapping(slide)))
  let cover: PyDict = new Map([['kind', 'cover']])
  if (slides.length && (scope.catalog.find(item(slides[0], 'kind'))?.opens ?? false)) cover = dict(slides.shift(), { cover: true, theme: COVER_THEME })
  const middle = slides.map((slide, n) => merged({ side: SIDES[n % 2]! }, slide, { theme: POINT_THEMES[n % 3]! }))
  return [cover, ...middle, ...closing(scope)]
}

/** Whether the post of copy.json `copy` makes a reel: `reel` among its formats. A wrong
 * `formats` counts as a reel here: the commands stop on it with its reason. */
export function makesReel(copy: PyDict, scope: Scope): boolean {
  try {
    return postFormats.of(copy, scope.config.formats).includes('reel')
  } catch (error) {
    if (error instanceof postFormats.FormatsError) return true
    throw error
  }
}

/** Stops if copy.json lacks one of `fields`, naming them. A post that makes no reel does not
 * need `reel_seconds`. */
export function require(cf: string, copy: PyDict, fields: readonly string[], scope: Scope): void {
  const needed = makesReel(copy, scope) ? fields : fields.filter((field) => field !== REEL_SECONDS)
  const missing = needed.filter((field) => !truthy(get(copy, field)))
  if (missing.length) throw new ModelsError(`copy.json of ${cf} without ${missing.join(', ')}`)
}

/** Stops with the problems `found` in the slides of the post of `copy`, if any. */
export function stopOn(copy: PyDict, found: readonly string[]): void {
  if (found.length) throw new ModelsError(`the slides of ${str(item(copy, 'name'))} do not work:\n` + found.join('\n'))
}

/** The approved illustrations or pictures of the post that are not next to its copy.json. */
export function notBeside(saved: string, images: readonly string[]): string[] {
  return images.filter((image) => !pypath.isFile(image)).map((image) => `${pypath.name(image)} is not in ${saved}`)
}

/** copy.json composed with the research of facts.json, if any, once its `slides`, the length of
 * the reel of `model` (within `maxSeconds`, if given and the post makes a reel) and the caption
 * follow the rules of the models built like the explainer. */
export function withSlides(model: Model, saved: string, copy: PyDict, slides: Py, maxSeconds: Py | undefined, scope: Scope): PyDict {
  const known = pypath.join(saved, 'facts.json')
  const found = pypath.exists(known) ? readJson(known) : new Map()
  const research = get(found, 'research', [])!
  const limit = makesReel(copy, scope) ? maxSeconds : null
  let problems = slideProblems(model, slides, research, limit ?? null, copy, scope)
  const list = iter(slides)
  problems = [...problems, ...varietyProblems(list, copy, scope)]
  problems = [...problems, ...captionProblems(item(copy, 'caption'), found, scope)]
  problems = [...problems, ...referenceProblems(found, list)]
  const images = list.filter((slide) => contains(slide, 'image')).map((slide) => pypath.join(saved, str(item(slide, 'image'))))
  stopOn(copy, [...problems, ...notBeside(saved, images)])
  return merged(copy, { research, hook_text: hookText(item(copy, 'hook')), images })
}

/** The variety the brand pack asks of a carousel ([variety] compositions): at least that many
 * different compositions, a block with its layout, among the slides of copy.json. */
export function varietyProblems(slides: readonly Py[], copy: PyDict, scope: Scope): string[] {
  const least = scope.brand.min_compositions
  let makesCarousel: boolean
  try {
    makesCarousel = postFormats.of(copy, scope.config.formats).includes('carousel')
  } catch (error) {
    if (!(error instanceof postFormats.FormatsError)) throw error
    makesCarousel = true
  }
  if (least === null || !makesCarousel || !slides.length) return []
  const used = sorted(new Set(slides.map((slide) => str(get(slide, 'kind', POINT)) + (truthy(get(slide, 'layout')) ? `/${str(get(slide, 'layout'))}` : ''))))
  if (BigInt(used.length) >= least) return []
  return [
    `the carousel uses ${used.length} compositions (${used.join(', ')}), the brand pack asks for at least ${least} ([variety] compositions of brand.toml): change the block (kind) or the layout of some slides`,
  ]
}

/** The rules of the models built like the explainer: each slide a block among the kinds of
 * `model` (a point, if it does not pick one), with the block's rules, then the reel `model`
 * declares for the post (`post` with these `slides`) within `maxSeconds` (None: no limit). */
export function slideProblems(model: Model, given: Py, facts: Py, maxSeconds: Py | null, post: PyDict | null, scope: Scope): string[] {
  const research = bySource(facts)
  const slides = iter(given)
  const found: string[] = []
  slides.forEach((slide, index) => {
    const n = index + 1
    const where = `slide ${n} (${str(get(slide, 'title', ''))})`
    const kind = get(slide, 'kind', POINT)
    if (!model.kinds.some((name) => name === kind)) {
      if (isRenamed(kind)) found.push(`${where}: unknown kind «${kind}»: ${renamedBlock(kind)}`)
      else found.push(`${where}: unknown kind «${str(kind)}», they are ${model.kinds.join(', ')}`)
      return
    }
    const previous = n > 1 ? (slides[n - 2] as PyDict) : null
    found.push(...problemsOf(scope.catalog.get(kind), slide as PyDict, check(scope, where, research, { previous })))
  })
  if (maxSeconds === null || maxSeconds === undefined || found.length) return found
  const seconds = reelSeconds(model, merged(truthy(post) ? post! : new Map(), { slides: given }), scope)
  if (compareGt(seconds, maxSeconds)) found.push(`the reel lasts ${shown(seconds)} seconds, more than the ${str(maxSeconds)} of reel_seconds: shorten the texts or remove a slide`)
  return found
}

function compareGt(a: Num, b: Py): boolean {
  return compare(a, b, 'gt')
}
