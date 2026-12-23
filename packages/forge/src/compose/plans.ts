/**
 * The Scene Plans of a post, built once from the composed post, its selected formats and its
 * folders (ReelForge's plans.py): the carousel, the single image and the reel with its Voiceover
 * and music, each with the sources the Renderer stages (the presenter poses it shows, the approved
 * illustrations, the cover art). packages/content's `plans.reelTiming` is the part of the reel the
 * Handoff reads; this is the whole of it.
 */

import { presenter as presenters, presenterTrack, voiceover as voiceovers } from '../assets/index.ts'
import { outfitOf } from '../content/index.ts'
import { hookSize, imageSlide, modelOf, py, type PyDict, type Scope } from '../models/index.ts'
import * as compose from './compose.ts'
import { coverArt, type Art } from './cover.ts'

// The formats of a post, one Scene Plan each.
export const CAROUSEL = 'carousel'
export const REEL = 'reel'
export const IMAGE = 'image'

/** The Scene Plans of the selected formats (null for a format not selected) and the Voiceover of
 * the reel, if the post has one. */
export interface PostPlans {
  carousel: compose.CarouselPlan | null
  reel: compose.ReelPlan | null
  image: compose.ImagePlan | null
  voiceover: compose.Voiceover | null
}

/** What `of` takes besides the post: `music` finds the source of the music for a reel of that
 * many seconds (null: a silent reel; without it the reel has none), `art` the `cover.art` of the
 * brand pack already loaded (without it, `of` loads it), `cwd` the folder relative paths start
 * from. */
export interface PlanOptions {
  music?: ((seconds: compose.ReelPlan['seconds']) => string | null) | null
  art?: Art | null
  cwd?: string
  /** The renders folder, where a model that builds its own reel (a montage) finds what it made
   * there (the assembled footage); the project's by default. */
  out?: string
}

/** The Scene Plans of post `cf` (composed as `post`, its folder in `content`) for `formats`. The
 * reel's scenes follow the Voiceover in the post's voices folder; one that does not fit the
 * scenes stops here, before anything is written; its presenter track, if the step wrote one, rides
 * on it. The reel Scene Plan is built once and then given its music (compose.scored). A model
 * that builds its own reel (a montage, Model.reelPlan) builds it here from the renders folder
 * `out`, and gets the music the same way. */
export async function of(cf: string, post: PyDict, content: string, formats: readonly string[], scope: Scope, options: PlanOptions = {}): Promise<PostPlans> {
  const cwd = options.cwd ?? process.cwd()
  const art = options.art !== undefined ? options.art : await coverArt(scope)
  const model = modelOf(post, scope)
  const plans: PostPlans = { carousel: null, reel: null, image: null, voiceover: null }
  if (formats.includes(CAROUSEL)) {
    const carousel = compose.carouselPlan(model.carousel(post, scope))
    plans.carousel = { ...carousel, sources: sources(cf, post, content, carousel.slides.map((slide) => slide.slide), scope, art, [], cwd) }
  }
  if (formats.includes(IMAGE)) {
    const planned = compose.imagePlan(imageSlide(model, post, scope))
    const slide = compose.deepCopy(planned.slide)
    plans.image = compose.imagePlan(slide, planned.block, planned.seconds, sources(cf, post, content, [slide], scope, art, [], cwd))
  }
  if (formats.includes(REEL) && model.reelPlan !== null) {
    const own = model.reelPlan(cf, post, content, options.out ?? scope.config.renders, scope, cwd)
    const found = voiceovers.found(scope.config, scope.brand, cf, content, 1)
    let reel = compose.ownReelPlan(own, model.loudness)
    const source = options.music ? options.music(reel.seconds) : null
    if (source) reel = compose.scored(reel, source)
    plans.reel = { ...reel, sources: sources(cf, post, content, [], scope, art, [], cwd) }
    plans.voiceover = found === null ? null : { ...found, track: null }
  } else if (formats.includes(REEL)) {
    const scenes = model.reel(post, scope)
    const found = voiceovers.found(scope.config, scope.brand, cf, content, scenes.length)
    const spoken = attached(cf, content, found, scope)
    let reel = compose.reelPlan(post, scenes, scope, spoken, null, cwd)
    const source = options.music ? options.music(reel.seconds) : null
    if (source) reel = compose.scored(reel, source)
    plans.reel = { ...reel, sources: sources(cf, post, content, scenes, scope, art, switched(post, spoken, scope), cwd) }
    plans.voiceover = spoken
  }
  return plans
}

/** The Voiceover of the post `cf` with its presenter track, if the step wrote one
 * (presenter_track.attached). */
export function attached(cf: string, content: string, spoken: voiceovers.Voiceover | null, scope: Scope): compose.Voiceover | null {
  if (spoken === null) return null
  const track = presenterTrack.read(scope.brand, cf, voiceovers.voicesFolder(scope.config, cf, content))
  return { ...spoken, track }
}

/** What the Renderer stages for a format of the post showing `slides`: the poses of the roles of
 * their blocks, those the slides pick and the `talking` poses, in the outfit of the post (stops if
 * one is missing); the approved illustrations next to copy.json, if the post has them; and the
 * cover art of the brand pack. Without a presenter in the brand pack the blocks remove her. */
export function sources(cf: string, post: PyDict, content: string, slides: readonly PyDict[], scope: Scope, art: Art | null, talking: readonly string[] = [], cwd: string = process.cwd()): compose.Sources {
  const pack = scope.brand
  let dressed = null
  if (pack.presenter) {
    const presenter = pack.presenter
    const poses: string[] = []
    const add = (name: string): void => {
      if (!poses.includes(name)) poses.push(name)
    }
    for (const slide of slides) {
      if (!slide.has('kind')) throw new py.PyException('KeyError', "'kind'")
      for (const role of scope.catalog.get(slide.get('kind')).poses) add(presenters.pose(presenter, role))
      const own = slide.get('pose')
      if (py.truthy(own)) add(own as string)
    }
    poses.push(...talking)
    if (poses.length) dressed = presenters.wardrobe(presenter, outfitOf(post, presenter)!, poses, cwd)
  }
  const images = post.get('images')
  const illustrations = images === undefined || images === null ? null : py.iter(images).map((image) => compose.absolute(py.str(image), cwd))
  const size = pack.art ? null : hookSize(post.has('hook_text') ? post.get('hook_text')! : '')
  return compose.sources({ presenter: dressed, illustrations, cover: { art, cf, content, hookSize: size } })
}

/** The talking poses of the post's outfit the pose track of the Voiceover switches to, which the
 * reel must dress too. */
export function switched(post: PyDict, spoken: compose.Voiceover | null, scope: Scope): string[] {
  const presenter = scope.brand.presenter
  if (presenter === null || spoken === null || spoken.track === null) return []
  const talking = presenter.talking.get(outfitOf(post, presenter)!) ?? []
  const found: string[] = []
  for (const [, pose] of spoken.track.poses) if (talking.includes(pose) && !found.includes(pose)) found.push(pose)
  return found
}
