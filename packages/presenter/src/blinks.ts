/**
 * The blinks of the talking presenter (ReelForge's blinks.py). The presenter track step adds the
 * blink times to the presenter track, under its own key:
 *
 *     "blink": {"duration": 0.11, "times": [1.9, 5.32, 8.4, …]}
 *
 * the first between 1.5 and 2.5 s, then one every 2.7 to 4.9 s, drawn from a seed taken from the
 * post (its name), so the same post always blinks at the same times; a blink that would fall
 * within 0.3 s of the start of a scene or of a change of pose moves to just after it, and none
 * falls in the last half second. A talking pose blinks only if its fit file has an eyelid patch
 * (`eyelids`).
 *
 * The blink loop is derived from build-presenter.py of Talking Explainer
 * (https://github.com/brewed-ops/talking-explainer), MIT License, Copyright (c) 2026 Kenneth
 * Villar, through ReelForge's reimplementation.
 */

import { rethrownAs } from '@social-forge/assets-read'
import * as reader from '@social-forge/assets-read/blinks'
import { AWAY, onChange } from '@social-forge/assets-read/blinks'
import type { Presenter } from '@social-forge/project'
import { round } from '@social-forge/pyformat'
import { PresenterError } from './errors.ts'
import type { Patch } from './presenter.ts'
import { PyRandom } from './pyrandom.ts'

// The reading part (the eyelid patch of a pose, the blinks of a scene) is in packages/assets-read;
// here it stops with PresenterError.
export { AWAY, inScene, onChange } from '@social-forge/assets-read/blinks'
export type { Blink } from '@social-forge/assets-read/blinks'

/** When the first blink may come, the shortest and longest interval between two, how long a
 * blink lasts, how far from the start of a scene and from the end of the Voiceover, in seconds. */
export const FIRST: [number, number] = [1.5, 2.5]
export const SHORTEST = 2.7
export const LONGEST = 4.9
export const DURATION = 0.11
export const LAST = 0.5

/** The blinks of the presenter track of a Voiceover of `seconds` whose scenes start or whose
 * presenter changes pose at `starts`, drawn from `seed` (the post). A blink that falls on one of
 * them moves to just after it. */
export function track(seed: string, seconds: number, starts: number[]): { duration: number; times: number[] } {
  const draw = new PyRandom(seed)
  const times: number[] = []
  let at = round(draw.uniform(FIRST[0], FIRST[1]), 2)
  while (at < seconds - LAST) {
    const near = starts.filter((start) => onChange(at, DURATION, start))
    if (near.length) {
      // Moved just after the start of the scene, not dropped.
      at = round(Math.max(...near) + AWAY + 0.01, 2)
      continue
    }
    times.push(at)
    at = round(at + draw.uniform(SHORTEST, LONGEST), 2)
  }
  return { duration: DURATION, times }
}

/** The eyelid patch of the talking pose `pose` of the outfit, from its fit file; null if it has
 * none. Stops on an eyelid entry it cannot read. */
export const eyelids: (presenter: Presenter, outfit: string, pose: string, cwd?: string) => Patch | null = rethrownAs(PresenterError, reader.eyelids)
