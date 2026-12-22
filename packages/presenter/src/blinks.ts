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

import { brand, py, pypath, type Presenter } from '@social-forge/project'
import { round } from '@social-forge/pyformat'
import { PresenterError } from './errors.ts'
import { patch, typeName, type Patch } from './presenter.ts'
import { PyError, readJson } from './pyio.ts'
import { PyRandom } from './pyrandom.ts'

/** When the first blink may come, the shortest and longest interval between two, how long a
 * blink lasts, how far from the start of a scene and from the end of the Voiceover, in seconds. */
export const FIRST: [number, number] = [1.5, 2.5]
export const SHORTEST = 2.7
export const LONGEST = 4.9
export const DURATION = 0.11
export const AWAY = 0.3
export const LAST = 0.5

/** The blinks of the presenter in a scene: the eyelid patches of the poses she blinks in, each
 * [pose, patch], how long a blink lasts and each blink as [when it starts, in seconds in the
 * reel, the pose she is in then]. */
export interface Blink {
  eyelids: Array<[string, Patch]>
  duration: number
  times: Array<[number, string]>
}

/** Whether a blink from `at` lasting `duration` falls on the moment `change` where the presenter
 * changes (a scene start or a pose change): it starts or ends within AWAY of it
 * (presenter_track.on_change of ReelForge). */
export function onChange(at: number, duration: number, change: number): boolean {
  return Math.abs(at - change) <= AWAY || Math.abs(at + duration - change) <= AWAY
}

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
export function eyelids(presenter: Presenter, outfit: string, pose: string, cwd: string = process.cwd()): Patch | null {
  const file = brand.fitFile(presenter, outfit, pose)
  try {
    const fit = readJson(file, cwd)
    if (!py.isDict(fit)) throw new PyError(`'${typeName(fit)}' object has no attribute 'get'`)
    const box = fit.get('eyelids')
    if (box === undefined || box === null) return null
    return patch(box, pypath.join(presenter.folder, outfit), cwd)
  } catch (error) {
    if (!(error instanceof PyError)) throw error
    throw new PresenterError(`${file}: not an eyelid fit (${error.message}): cut it again with \`reelforge eyelids\``)
  }
}

/** The blinks of the scene from `start` for `seconds` whose presenter is in the poses `poses`
 * (each [from when, pose], the first at the start): those of the track that start and end in it
 * while she is in a pose with eyelids (`patches`, by pose); null if there are none. */
export function inScene(patches: Map<string, Patch>, duration: number, times: number[], start: number, seconds: number, poses: Array<[number, string]>): Blink | null {
  const end = start + seconds
  const shown = (at: number): string => {
    const before = poses.filter(([since]) => since <= at)
    if (!before.length) throw new RangeError('list index out of range')
    return before[before.length - 1]![1]
  }
  const inside: Array<[number, string]> = []
  for (const t of times) {
    if (!(start <= t && t + duration < end)) continue
    const pose = shown(t)
    if (patches.has(pose)) inside.push([t, pose])
  }
  if (!inside.length) return null
  const used = [...new Set(inside.map(([, pose]) => pose))]
  return { eyelids: used.map((pose) => [pose, patches.get(pose)!]), duration, times: inside }
}
