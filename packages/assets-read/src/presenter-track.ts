/**
 * The Presenter track file, next to voice.wav in the voices folder of the post (the reading part
 * of ReelForge's presenter_track.py): read back with its version check, and the talking data of a reel
 * scene the render reads from it (talkingScene). Writing it (the presenter track step) stays in
 * packages/media-gen, which gives these again.
 *
 *     presenter-track.json
 *     {"version":1,
 *      "mouth":{"rate":15,"lead":0.03,"visemes":["rest","rest","closed","open",…]},
 *      "bob":{"rate":15,"envelope":[0.0,0.0,0.42,0.61,…]},
 *      "poses":[[3.5,"point"],…],
 *      "blink":{"duration":0.11,"times":[1.9,5.32,…]}}
 *
 * Each later feature gets its own top-level key, and a track without it reads without it;
 * `version` changes only for a format the render can no longer read.
 */

import { readFileSync, statSync } from 'node:fs'
import { py, pyjson, pypath, type Brand, type Presenter } from '@social-forge/project'
import { round } from '@social-forge/pyformat'
import { AssetsReadError } from './errors.ts'
import { eyelids, inScene, onChange, type Blink } from './blinks.ts'
import { fixedPoses, outfitOf, REST, talking, typeName, VISEMES, type Patch, type Talking } from './presenter.ts'
import { fileNames } from './voiceover.ts'

/** The file, next to voice.wav, and the version of its format the render reads. */
export const FILE = 'presenter-track.json'
export const VERSION = 1
export const BLINK = 'blink'

/** The presenter track: one viseme per frame of the mouth, frame i from i/mouthRate - lead
 * seconds, and one level of the talking bob per frame, frame i at i/bobRate seconds. A rate is a
 * bigint when the step wrote an int, a number when it was read back as a float. */
export interface Track {
  mouthRate: number | bigint
  lead: number
  visemes: string[]
  bobRate: number | bigint
  bob: number[]
  /** The blinks: how long one lasts and when each starts, in seconds; none in a track without. */
  blinkDuration: number
  blinks: number[]
  /** The pose changes, each [time in the reel, pose], in time order. */
  poses: Array<[number, string]>
}

/** A Track with the defaults of a track without blinks and poses. */
export function track(fields: Pick<Track, 'mouthRate' | 'lead' | 'visemes' | 'bobRate' | 'bob'> & Partial<Track>): Track {
  return { blinkDuration: 0, blinks: [], poses: [], ...fields }
}

/** A ValueError, KeyError or TypeError of Python, with its str(). */
class Malformed extends Error {}

const key = (name: string): Malformed => new Malformed(py.reprString(name))

function get(data: py.Py | undefined, name: string): py.Py {
  if (py.isDict(data)) {
    if (!data.has(name)) throw key(name)
    return data.get(name)!
  }
  if (py.isList(data)) throw new Malformed('list indices must be integers or slices, not str')
  if (typeof data === 'string') throw new Malformed('string indices must be integers, not \'str\'')
  throw new Malformed(`'${typeName(data)}' object is not subscriptable`)
}

/** float(value) of Python, for the values of a track. */
function float(value: py.Py): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    const parsed = Number(value.trim())
    if (value.trim() !== '' && !Number.isNaN(parsed)) return parsed
    throw new Malformed(`could not convert string to float: ${py.reprString(value)}`)
  }
  throw new Malformed(`float() argument must be a string or a real number, not '${typeName(value)}'`)
}

function iterate(value: py.Py): py.Py[] {
  if (py.isList(value)) return value
  if (typeof value === 'string') return [...value]
  if (py.isDict(value)) return [...value.keys()]
  throw new Malformed(`'${typeName(value)}' object is not iterable`)
}

const isNumber = (value: py.Py): boolean => typeof value === 'number' || typeof value === 'bigint'

/** The duration and the times of the blinks of a track (its `blink` value); none without it. */
export function blinksOf(data: py.Py | undefined): [number, number[]] {
  if (data === undefined || data === null) return [0, []]
  const duration = get(data, 'duration')
  const times = get(data, 'times')
  if (!isNumber(duration) || Number(duration) <= 0) throw new Malformed(`blink.duration ${py.repr(duration)}`)
  if (!py.isList(times) || !times.every(isNumber)) throw new Malformed(`blink.times ${py.repr(times)}`)
  return [Number(duration), times.map(Number)]
}

/** The pose changes of a track: each change as [time in the reel, pose], in time order. */
export function posesOf(poses: py.Py): Array<[number, string]> {
  const changes: Array<[number, string]> = []
  for (const change of iterate(poses)) {
    if (!py.isList(change) && !py.isDict(change) && typeof change !== 'string') {
      throw new Malformed(`cannot unpack non-iterable ${typeName(change)} object`)
    }
    const pair = iterate(change)
    if (pair.length !== 2) throw new Malformed(`${pair.length > 2 ? 'too many values to unpack' : 'not enough values to unpack'} (expected 2, got ${pair.length})`)
    changes.push([round(float(pair[0]!), 2), py.str(pair[1])])
  }
  for (const change of iterate(poses)) if (typeof iterate(change)[1] !== 'string') throw new Malformed('a pose change without the name of its pose')
  for (let i = 1; i < changes.length; i++) if (changes[i]![0] < changes[i - 1]![0]) throw new Malformed('pose changes not in time order')
  return changes
}

/** The track of the JSON `data`; Malformed if it is not one of this version. */
export function decoded(data: py.Py): Track {
  const version = get(data, 'version')
  if (!py.equal(version, BigInt(VERSION))) throw new Malformed(`version ${py.repr(version)}, not ${VERSION}`)
  const mouth = get(data, 'mouth')
  const bob = get(data, 'bob')
  const [duration, times] = blinksOf((data as py.PyDict).get(BLINK))
  return {
    mouthRate: float(get(mouth, 'rate')),
    lead: float(get(mouth, 'lead')),
    visemes: iterate(get(mouth, 'visemes')) as string[],
    bobRate: float(get(bob, 'rate')),
    bob: iterate(get(bob, 'envelope')).map(float),
    blinkDuration: duration,
    blinks: times,
    poses: posesOf((data as py.PyDict).get('poses') ?? []),
  }
}

/** The presenter track of the post `cf` in its voices folder `folder`; null without it. Stops if
 * it is older than voice.wav or timings.json or if it is not a track of this version. */
export function read(pack: Brand, cf: string, folder: string): Track | null {
  const file = pypath.join(folder, FILE)
  if (!pypath.isFile(file)) return null
  const names = fileNames(pack)
  const mtime = statSync(file).mtimeMs
  for (const source of [pypath.join(folder, names.wav), pypath.join(folder, names.timings)]) {
    let then: number
    try {
      then = statSync(source).mtimeMs
    } catch (error) {
      throw new AssetsReadError(py.oserror(error, source))
    }
    if (mtime < then) throw new AssetsReadError(`${cf}: ${file} is older than ${pypath.name(source)}: run \`reelforge presenter-track ${cf}\` again`)
  }
  let found: Track
  try {
    found = decoded(pyjson.loads(readFileSync(file, 'utf8')))
  } catch (error) {
    const said = error instanceof Malformed || error instanceof pyjson.JSONDecodeError ? error.message : null
    if (said === null) throw error
    throw new AssetsReadError(`${cf}: ${file} is not a presenter track (${said}): run \`reelforge presenter-track ${cf}\``)
  }
  const known = new Set([REST, ...VISEMES])
  const unknown = found.visemes.some((viseme) => !known.has(viseme))
  if (unknown || Number(found.mouthRate) <= 0 || Number(found.bobRate) <= 0) {
    throw new AssetsReadError(`${cf}: ${file} is not a presenter track: run \`reelforge presenter-track ${cf}\``)
  }
  return found
}

/** The talking presenter of one scene, resolved from the presenter track. */
export interface TalkingScene {
  pose: Talking
  /** The visemes as changes, each [time in the reel, viseme], the first at the start. */
  visemes: Array<[number, string]>
  bobFrame: number
  bob: Array<[number, number]>
  poses: Array<[number, Talking]>
  blink: Blink | null
}

/** The talking data of the scene of `slide` from `start` for `seconds`, if the slide shows her in
 * a talking pose of the post's outfit; otherwise null, and she stays still. */
export function talkingScene(pack: Brand, post: py.PyDict, slide: py.PyDict, start: number, seconds: number, found: Track, cwd: string = process.cwd()): TalkingScene | null {
  const presenter = pack.presenter
  const own = slide.get('pose')
  if (presenter === null || slide.get('presenter') === false || own === undefined) return null
  const outfit = outfitOf(post, presenter)!
  const pose = talking(presenter, outfit, py.str(own), cwd)
  if (pose === null) return null
  const end = round(start + seconds, 2)
  const mouthRate = Number(found.mouthRate)
  const changes: Array<[number, string]> = []
  found.visemes.forEach((viseme, i) => {
    if (i === 0 || viseme !== found.visemes[i - 1]) changes.push([Math.max(0, round(i / mouthRate - found.lead, 2)), viseme])
  })
  const first = [...changes].reverse().find(([at]) => at <= start)?.[1] ?? 'rest'
  const visemes: Array<[number, string]> = [[start, first], ...changes.filter(([at]) => start < at && at < end)]
  const bobRate = Number(found.bobRate)
  const bob = found.bob.map((level, i) => [round(i / bobRate, 2), level] as [number, number]).filter(([at]) => start <= at && at < end)
  const poses = poseChanges(presenter, outfit, pose.pose, start, end, found, cwd)
  return { pose, visemes, bobFrame: round(1 / bobRate, 4), bob, poses, blink: sceneBlinks(presenter, outfit, pose.pose, poses, start, seconds, found, cwd) }
}

/** The changes of the pose track inside the scene, only to the other talking poses of the
 * outfit, never in or to the cover and closing poses. */
export function poseChanges(presenter: Presenter, outfit: string, own: string, start: number, end: number, found: Track, cwd: string = process.cwd()): Array<[number, Talking]> {
  const fixed = fixedPoses(presenter)
  if (fixed.includes(own)) return []
  const changes: Array<[number, Talking]> = []
  let current = own
  for (const [at, name] of found.poses) {
    if (!(start < at && at < end) || name === current || fixed.includes(name)) continue
    const pose = talking(presenter, outfit, name, cwd)
    if (pose !== null) {
      changes.push([at, pose])
      current = name
    }
  }
  return changes
}

/** The blinks of the track that fall in the scene while she is in a talking pose with an eyelid
 * patch, never within blinks.AWAY of one of her pose changes; null if there are none. */
export function sceneBlinks(presenter: Presenter, outfit: string, own: string, changes: Array<[number, Talking]>, start: number, seconds: number, found: Track, cwd: string = process.cwd()): Blink | null {
  if (!found.blinks.length) return null
  const poses: Array<[number, string]> = [[start, own], ...changes.map(([at, pose]) => [at, pose.pose] as [number, string])]
  const patches = new Map<string, Patch>()
  for (const [, name] of poses) {
    const patch = eyelids(presenter, outfit, name, cwd)
    if (patch !== null) patches.set(name, patch)
  }
  const duration = found.blinkDuration
  const times = found.blinks.filter((t) => !changes.some(([at]) => onChange(t, duration, at)))
  return inScene(patches, duration, times, start, seconds, poses)
}
