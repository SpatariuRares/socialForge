/**
 * The pose changes of the presenter track (ReelForge's pose_track.py): inside each voiced scene
 * whose presenter is in a talking pose, the presenter switches to another talking pose of the
 * post's outfit every 2 to 4 seconds, on the start of a word, a little before it. The words come
 * from the optional word timings of timings.json; without them the changes are evenly spaced
 * inside the scene, and so are they across a stretch without words, so no pose holds more than 4
 * seconds. The cover and closing poses (`greet`, `celebrate`) keep their meaning: a scene in one
 * of them never changes and she never switches to them. The track gets the changes as
 *
 *     "poses": [[3.5, "point"], [6.1, "think"], …]
 *
 * each [time in the reel, in seconds, talking pose], in time order. Same post and same timings,
 * same changes: the choices come from a seed made of the post's name and the scene.
 *
 * Derived from presenter-track.json and set-presenter.py of Talking Explainer
 * (https://github.com/brewed-ops/talking-explainer), MIT License, Copyright (c) 2026 Kenneth
 * Villar, through ReelForge's reimplementation.
 */

import { readFileSync } from 'node:fs'
import { paths, py, pyjson, pypath, type Brand, type Config } from '../project/index.ts'
import { presenter as presenterModule, PyRandom } from './presenter/index.ts'
import { round } from '../util/pyformat.ts'
import { MediaGenError } from '../images/errors.ts'
import { reel } from './reel.ts'
import { fileNames, length, sceneEnds, startsOf, voicesFolder, wordStarts } from './voiceover.ts'

/** A pose holds at least this long and, where the words allow it, at most this long. */
export const HOLD = 2.0
export const LONGEST = 4.0
/** The change comes this much before the start of its word. */
export const CUE = 0.1
/** Without word timings, a change about this often. */
export const EVERY = 3.0

/** copy.json of the post `cf`, as the models read it. */
export function copyOf(config: Config, cf: string, content: string): py.PyDict {
  const file = pypath.join(paths.postFolder(config, cf, content), 'copy.json')
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    throw new MediaGenError(py.oserror(error, file))
  }
  let post: py.Py
  try {
    post = pyjson.loads(text)
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new MediaGenError(`${file}: not JSON (${error.message})`)
    throw error
  }
  if (!py.isDict(post)) throw new MediaGenError(`${file}: not a JSON object`)
  return post
}

/** The pose track of the post `cf`: its changes as [time in the reel, pose]; none without a
 * presenter or without at least two talking poses of the outfit that are not the cover's or the
 * closing's. */
export function poses(config: Config, pack: Brand, cf: string, content: string): Array<[number, string]> {
  const presenter = pack.presenter
  if (presenter === null) return []
  const post = copyOf(config, cf, content)
  const fixed = presenterModule.fixedPoses(presenter)
  const outfit = presenterModule.outfitOf(post, presenter)
  const pool = (presenter.talking.get(outfit ?? '') ?? []).filter((pose) => !fixed.includes(pose))
  if (pool.length < 2) return []
  const scenes = reel(post, pack, config)
  const folder = voicesFolder(config, cf, content)
  const names = fileNames(pack)
  const wav = pypath.join(folder, names.wav)
  const timings = pypath.join(folder, names.timings)
  const seconds = length(wav)
  const starts = startsOf(timings, seconds)
  const cues = wordStarts(timings).map((at) => round(at - CUE, 2))
  const ends = sceneEnds({ wav, seconds, starts })
  const track: Array<[number, string]> = []
  const count = Math.min(starts.length, scenes.length)
  for (let n = 0; n < count; n++) {
    const slide = scenes[n]!
    let pose = slide.get('pose')
    if (slide.get('presenter') === false || typeof pose !== 'string' || !pool.includes(pose)) continue
    const start = round(starts[n]!, 2)
    const end = round(ends[n]!, 2)
    const inside = cues.filter((at) => start < at && at < end)
    const choice = new PyRandom(`${cf}:${n}`)
    const times = inside.length ? onWords(start, end, inside, choice) : evenly(start, end)
    for (const at of times) {
      const current: string = pose
      pose = choice.choice(pool.filter((other) => other !== current))
      track.push([at, pose])
    }
  }
  return track
}

/** The changes of a scene on the word cues `cues`: each 2 to 4 seconds after the one before (the
 * scene start for the first), the nearest cue to a drawn moment; across a stretch without words
 * an even step (across). The last pose holds at least 2 seconds too. */
export function onWords(start: number, end: number, cues: number[], choice: PyRandom): number[] {
  const times: number[] = []
  let last = start
  for (;;) {
    const fits = cues.filter((at) => round(at - last, 2) >= HOLD && round(end - at, 2) >= HOLD)
    if (!fits.length && round(end - last, 2) <= LONGEST) return times
    const aim = last + choice.uniform(HOLD, LONGEST)
    const near = fits.filter((at) => round(at - last, 2) <= LONGEST)
    if (near.length) {
      let best = near[0]!
      for (const at of near.slice(1)) {
        const [a, b] = [Math.abs(at - aim), Math.abs(best - aim)]
        if (a < b || (a === b && at < best)) best = at
      }
      last = best
    } else {
      last = across(last, fits, end)
    }
    times.push(last)
  }
}

/** The next change in a stretch without words from `last`: the stretch up to the next cue (or the
 * end of the scene) in equal steps of at most 4 seconds, the first of them, kept 2 to 4 seconds
 * after `last` and 2 seconds before the end. */
export function across(last: number, fits: number[], end: number): number {
  const until = fits.length ? fits[0]! : end
  const steps = Math.ceil(round((until - last) / LONGEST, 2))
  const at = last + (until - last) / steps
  return round(Math.min(Math.max(at, last + HOLD), last + LONGEST, end - HOLD), 2)
}

/** Python's round() of a float to an int: ties to even. */
function roundInt(x: number): number {
  const floor = Math.floor(x)
  const diff = x - floor
  if (diff > 0.5) return floor + 1
  if (diff < 0.5) return floor
  return floor % 2 === 0 ? floor : floor + 1
}

/** The changes of a scene without word timings: the scene in equal parts of about 3 seconds. */
export function evenly(start: number, end: number): number[] {
  const parts = roundInt((end - start) / EVERY)
  const times: number[] = []
  for (let k = 1; k < parts; k++) times.push(round(start + (k * (end - start)) / parts, 2))
  return times
}
