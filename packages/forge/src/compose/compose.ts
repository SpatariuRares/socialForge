/**
 * The Scene Plans of a post, as data (ReelForge's compose.py): an image frame, carousel slides or
 * reel scenes, each from its block of the catalog, with their order, timing, numbering, cuts and
 * sounds and the Voiceover, and the sources the Renderer stages besides the sounds (Sources). The
 * Engine hands them to the Renderer of the project, which makes them pages, video and images.
 *
 * The numbers keep Python's int and float apart (`Num`: a bigint is an int), as the Scene Plan
 * does: the first scene starts at `0`, a scene as long as its block says `3`, a voiced one `1.5`.
 */

import { blockSeconds, modelOf, py, sound, WIPE, type CaptionGroup, type FootageTrack, type Num, type Overlay, type OwnReel, type PyDict, type Scope, type Sound } from '../models/index.ts'
import type { Voiceover as Spoken, Track, Wardrobe } from '../assets/index.ts'
import { presenterTrack } from '../assets/index.ts'
import { pypath } from '../project/index.ts'
import { round as roundFloat } from '../util/pyformat.ts'
import type { Art } from './cover.ts'

export type TalkingScene = presenterTrack.TalkingScene
export type { CaptionGroup, FootageTrack, Overlay, Word } from '../models/index.ts'

// The sounds of the reel format: the music (the engine picks it from the brand pack tracks, as
// long as the reel), lower under a Voiceover, the whoosh of each cut and the Voiceover, from the
// start of the reel at full volume. These are timing and mixing cues, not default audio sources:
// the Scene Plan gives each its absolute source file, and the Renderer stages it in its own layout.
export const MUSIC: Sound = sound('bgm', '', 0n, 0.8, { fadeIn: 0.2, fadeOut: 1.2 })
export const UNDER_VOICEOVER = 0.3
export const WHOOSH: Sound = sound('whoosh', '', 0.57, 0.8, { role: 'cut' })
export const VOICEOVER: Sound = sound('voiceover', '', 0n, 1n)

/** How long a static frame lasts, standalone or in a carousel. */
export const SLIDE_SECONDS = 1n

/** The Voiceover of the reel and its presenter track, if the step wrote one
 * (presenter_track.attached). */
export interface Voiceover extends Spoken {
  track: Track | null
}

/** The cover art of a post: the brand pack's `cover.art`, which writes it into a project, null
 * without one; and, without art, the size of the hook, in px. */
export interface Cover {
  art: Art | null
  cf: string
  content: string
  hookSize: bigint | null
}

/** What the Renderer stages in a project besides the sounds: the presenter poses the project
 * shows (null without a presenter or a pose), the approved illustrations of the post as absolute
 * files (null if the post has none to give, empty to clear them) and the cover art (null: the
 * Renderer stages nothing, as for a plan made by hand). */
export interface Sources {
  presenter: Wardrobe | null
  illustrations: string[] | null
  cover: Cover | null
}

export const sources = (fields: Partial<Sources> = {}): Sources => ({ presenter: null, illustrations: null, cover: null, ...fields })

/** The Scene Plan of a single image: the slide, its block, the frame duration and the sources. */
export interface ImagePlan {
  readonly slide: PyDict
  readonly block: string
  readonly seconds: Num
  readonly sources: Sources | null
}

/** A copy of the slide, as ImagePlan.slide gives the Renderer a working dictionary without sharing
 * the planned one (copy.deepcopy). */
export function deepCopy<T>(value: T): T {
  if (value instanceof Map) return new Map([...value].map(([key, item]) => [key, deepCopy(item)])) as T
  if (Array.isArray(value)) return value.map(deepCopy) as T
  return value
}

export function imagePlan(slide: PyDict, block: string = slide.get('kind') as string, seconds: Num = SLIDE_SECONDS, planned: Sources | null = null): ImagePlan {
  if (!slide.has('kind') && arguments.length < 2) throw new py.PyException('KeyError', "'kind'")
  return { slide: deepCopy(slide), block, seconds, sources: planned }
}

/** A slide of the carousel in its Scene Plan: the slide of the post, its block, its number «n/N»
 * and when it starts and how long it lasts, in seconds. */
export interface CarouselSlide {
  slide: PyDict
  block: string
  number: bigint
  start: bigint
  seconds: bigint
}

/** The Scene Plan of the carousel: its slides in order and the sources to stage; `total` and
 * `seconds` (carouselTotal, carouselSeconds) follow from the slides. */
export interface CarouselPlan {
  slides: CarouselSlide[]
  sources: Sources | null
}

export const carouselTotal = (plan: CarouselPlan): bigint => BigInt(plan.slides.length)
export const carouselSeconds = (plan: CarouselPlan): bigint => plan.slides.reduce((total, slide) => total + slide.seconds, 0n)

/** The slides of the carousel in their order, one per second, each numbered of the total. */
export function carouselPlan(slides: readonly PyDict[]): CarouselPlan {
  return {
    slides: slides.map((slide, index) => {
      if (!slide.has('kind')) throw new py.PyException('KeyError', "'kind'")
      const number = BigInt(index + 1)
      return { slide, block: slide.get('kind') as string, number, start: (number - 1n) * SLIDE_SECONDS, seconds: SLIDE_SECONDS }
    }),
    sources: null,
  }
}

/** A scene of the reel in the Scene Plan: its slide, the block it picks, when it starts and how
 * long it lasts, in seconds, the sounds of its block at their time in the reel, and the lip sync of
 * its presenter if she is in a talking pose and the Voiceover has a presenter track. */
export interface ReelScene {
  slide: PyDict
  block: string
  start: Num
  seconds: Num
  sounds: Sound[]
  presenter: TalkingScene | null
}

/** A cut of the reel: when its wipe starts, the colour of the wipe (`action` or `accent`) and its
 * whoosh. */
export interface ReelCut {
  start: number
  colour: 'action' | 'accent'
  whoosh: Sound | null
}

/** The Scene Plan of the reel: its scenes, the cuts between them, the music, the sound of the
 * Voiceover if it has one, how long it lasts, whether the music mixes after the whooshes of the
 * cuts, and the sources to stage besides the sounds. A montage has no scenes: its footage under
 * the whole reel, the overlays over it and the caption groups of its words, with the moment of
 * its cover (`cover`, seconds; null or absent: after the first scene). The level of the reel is
 * its model's (`loudness`, LUFS; absent: the social level). The plans of the other models leave
 * the montage parts out, so they are what they were. */
export interface ReelPlan {
  scenes: ReelScene[]
  cuts: ReelCut[]
  music: Sound | null
  voiceover: Sound | null
  seconds: Num
  musicAfterCuts: boolean
  sources: Sources | null
  footage?: FootageTrack | null
  overlays?: Overlay[]
  captions?: CaptionGroup[]
  cover?: number | null
  loudness?: number
}

/** The reel Scene Plan of the reel a model builds itself (a montage): no scenes, no cuts and no
 * music, the cut voice as its Voiceover, the footage, the overlays, the captions, its cover and
 * the model's level. */
export function ownReelPlan(own: OwnReel, loudness: number): ReelPlan {
  return {
    scenes: [],
    cuts: [],
    music: null,
    voiceover: replaced(VOICEOVER, { src: own.voice.src, seconds: own.voice.seconds }),
    seconds: own.seconds,
    musicAfterCuts: false,
    sources: null,
    footage: own.footage,
    overlays: own.overlays,
    captions: own.captions,
    cover: own.cover,
    loudness,
  }
}

/** round(x, n) of Python: an int stays an int. */
export function round(x: Num, digits: number): Num {
  return typeof x === 'bigint' ? x : roundFloat(x, digits)
}

/** The sound with some fields replaced (dataclasses.replace). */
const replaced = (cue: Sound, fields: Partial<Sound>): Sound => ({ ...cue, ...fields })

/** The Scene Plan of the reel: the scenes one after the other, each as long as its block says.
 * With a `voiceover`, one script block per scene: each voiced scene lasts until the next script
 * block starts, the last one until the voiceover ends; the scenes after it keep the length of
 * their block. The sounds of each block at their offset from the start of its scene, or where the
 * block moves them for the length of the scene. A cut at the start of each scene after the first,
 * its wipe centred on the change, its colour in turn and its whoosh with the wipe; the Voiceover
 * as long as voice.wav, in hundredths of a second. `music` is the absolute source of the track;
 * the Voiceover's source is its voice.wav, made absolute (from `cwd`). */
export function reelPlan(post: PyDict, scenes: readonly PyDict[], scope: Scope, voiceover: Voiceover | null = null, music: string | null = null, cwd: string = process.cwd()): ReelPlan {
  const voicedEnds = voiceover ? [...voiceover.starts.slice(1), voiceover.seconds].map((end) => roundFloat(end, 2)) : []
  const planned: ReelScene[] = []
  let at: Num = 0n
  for (const [n, scene] of scenes.entries()) {
    if (!scene.has('kind')) throw new py.PyException('KeyError', "'kind'")
    const block = scope.catalog.get(scene.get('kind'))
    const voiced = n < voicedEnds.length
    const seconds: Num = voiced ? roundFloat(voicedEnds[n]! - Number(at), 2) : blockSeconds(block, scene, post, scope)
    const offsets = block.offsets(seconds)
    const sounds: Sound[] = []
    for (const cue of block.sounds) {
      const found = effect(cue, scope, cwd)
      if (found === null) continue
      const offset = Object.hasOwn(offsets, found.id) ? offsets[found.id]! : found.at
      sounds.push(replaced(found, { at: round(py.add(at, offset), 2) }))
    }
    const track = voiced && voiceover ? voiceover.track : null
    const lips = track ? presenterTrack.talkingScene(scope.brand, post, scene, Number(at), Number(seconds), track, cwd) : null
    planned.push({ slide: scene, block: scene.get('kind') as string, start: at, seconds, sounds, presenter: lips })
    at = round(py.add(at, seconds), 2)
  }
  const cuts: ReelCut[] = planned.slice(1).map((scene, index) => {
    const n = index + 1
    const start = roundFloat(Number(scene.start) - WIPE / 2, 2)
    const cue = effect(WHOOSH, scope, cwd)
    return { start, colour: n % 2 === 0 ? 'accent' : 'action', whoosh: cue ? replaced(cue, { id: `whoosh-${n}`, at: start }) : null }
  })
  const spoken = voiceover ? replaced(VOICEOVER, { src: absolute(voiceover.wav, cwd), seconds: roundFloat(voiceover.seconds, 2) }) : null
  const model = modelOf(post, scope)
  const reel: ReelPlan = { scenes: planned, cuts, music: null, voiceover: spoken, seconds: at, musicAfterCuts: model.musicAfterCuts, sources: null, loudness: model.loudness }
  return music ? scored(reel, music) : reel
}

/** The reel Scene Plan `plan` with the music from the absolute source `music`: as long as the
 * reel, lower under its Voiceover if it has one. */
export function scored(plan: ReelPlan, music: string): ReelPlan {
  const volume = plan.voiceover ? UNDER_VOICEOVER : MUSIC.volume
  return { ...plan, music: replaced(MUSIC, { src: music, seconds: plan.seconds, volume }) }
}

/** Path.absolute(): from `cwd` when relative, nothing resolved. */
export function absolute(path: string, cwd: string = process.cwd()): string {
  return pypath.isAbsolute(path) ? pypath.normal(path) : pypath.join(cwd, path)
}

/** Resolve only declared roles, to the absolute file in the brand pack's effects folder
 * (style.sfx); explicit sources of custom blocks keep their meaning. */
export function effect(cue: Sound, scope: Scope, cwd: string = process.cwd()): Sound | null {
  if (cue.role === null) return cue
  const pack = scope.brand
  const source = pack.sfx_roles.get(cue.role)
  if (!source || pack.sfx === null) return null
  return replaced(cue, { src: absolute(pypath.join(pack.sfx, source), cwd), role: null })
}
