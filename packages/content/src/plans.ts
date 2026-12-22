/**
 * The timing of the reel of a post, as ReelForge's plans.py builds its Scene Plan
 * (`plans.of(cf, post, content, [REEL])` and compose.reel_plan): the scenes of the model one
 * after the other, each as long as its block says or, with a Voiceover in the voices folder of the
 * post, as long as its script block; and the checks the Scene Plan makes on the way (the
 * Voiceover fits the scenes, the presenter track is not older than the audio, the poses of the
 * scenes are in the outfit of the post). The Scene Plans themselves (the sounds, the cuts, the
 * music, the sources the Renderer stages) are compose.py's, and the render's: not here.
 */

import { blockSeconds, modelOf, type PyDict, type Scope } from '@social-forge/models'
import { presenterTrack, voiceover } from '@social-forge/media-gen'
import { presenter as presenters } from '@social-forge/presenter'
import { round } from '@social-forge/pyformat'
import { outfitOf } from './summary.ts'

/** One scene of the reel: its block, when it starts and how long it lasts, in seconds. */
export interface Scene {
  kind: string
  start: number
  seconds: number
}

/** The scenes of the reel and how long it lasts; `voiced`: with its Voiceover. */
export interface ReelTiming {
  scenes: Scene[]
  seconds: number
  voiced: boolean
}

/** The reel timing of post `cf` (composed as `post`, its folder in `content`). Stops, as the
 * Scene Plan stops before anything is written, on a Voiceover that does not fit the scenes, a
 * presenter track older than its audio or a pose missing from the outfit of the post. */
export function reelTiming(cf: string, post: PyDict, content: string, scope: Scope): ReelTiming {
  const scenes = modelOf(post, scope).reel(post, scope)
  const spoken = voiceover.found(scope.config, scope.brand, cf, content, scenes.length)
  // presenter_track.attached: the track, if the step wrote one, rides on the Voiceover.
  const track = spoken ? presenterTrack.read(scope.brand, cf, voiceover.voicesFolder(scope.config, cf, content)) : null
  const ends = spoken ? voiceover.sceneEnds(spoken) : []
  const planned: Scene[] = []
  let at = 0
  for (const [n, scene] of scenes.entries()) {
    const block = scope.catalog.get(scene.get('kind'))
    const seconds = n < ends.length ? round(ends[n]! - at, 2) : Number(blockSeconds(block, scene, post, scope))
    planned.push({ kind: scene.get('kind') as string, start: at, seconds })
    at = round(at + seconds, 2)
  }
  dressed(post, scenes, track?.poses ?? [], scope)
  return { scenes: planned, seconds: at, voiced: spoken !== null }
}

/** The poses the reel shows, in the outfit of the post (plans.sources): those of the roles of
 * the blocks of `slides`, those the slides pick and the talking poses the pose track switches to;
 * stops if one is missing. */
function dressed(post: PyDict, slides: readonly PyDict[], track: ReadonlyArray<readonly [number, string]>, scope: Scope): void {
  const presenter = scope.brand.presenter
  if (!presenter) return
  const outfit = outfitOf(post, presenter)!
  const poses = new Set<string>()
  for (const slide of slides) {
    for (const role of scope.catalog.get(slide.get('kind')).poses) poses.add(presenters.pose(presenter, role))
    const own = slide.get('pose')
    if (typeof own === 'string' && own) poses.add(own)
  }
  const talking = presenter.talking.get(outfit) ?? []
  for (const [, pose] of track) if (talking.includes(pose)) poses.add(pose)
  if (poses.size) presenters.wardrobe(presenter, outfit, [...poses])
}
