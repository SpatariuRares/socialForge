/**
 * The blinks of the talking presenter as the render reads them (the reading part of ReelForge's
 * blinks.py): the eyelid patch of a talking pose from its fit file and the blinks of the presenter
 * track that fall in a scene. Drawing the blink times (the presenter track step) stays in
 * packages/presenter, which gives these again.
 */

import { brand, py, pypath, type Presenter } from '@social-forge/project'
import { AssetsReadError } from './errors.ts'
import { patch, typeName, type Patch } from './presenter.ts'
import { PyError, readJson } from './pyio.ts'

/** How far a blink stays from the start of a scene or a change of pose, in seconds. */
export const AWAY = 0.3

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
    throw new AssetsReadError(`${file}: not an eyelid fit (${error.message}): cut it again with \`reelforge eyelids\``)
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
