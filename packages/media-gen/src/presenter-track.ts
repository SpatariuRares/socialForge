/**
 * The Presenter track file, next to voice.wav in the voices folder of the post (ReelForge's
 * presenter_track.py): written by the presenter track step (visemes.ts) and read back with its
 * version check by the reader of packages/assets-read, given again here with MediaGenError. The
 * render reads it to lip sync the talking poses; for each reel scene it asks for the talking data
 * (talkingScene): the visemes, the bob, the pose changes and the blinks within the scene, with
 * their rules: the cover and closing poses are fixed, and no blink falls on a pose change.
 *
 * One line of JSON with Python's separators and numbers (an int rate stays `15`, a float level is
 * `0.0`); the same track gives the same file, byte for byte.
 */

import { writeFileSync } from 'node:fs'
import { rethrownAs } from '@social-forge/assets-read'
import * as reader from '@social-forge/assets-read/presenter-track'
import { BLINK, VERSION, FILE, type Track } from '@social-forge/assets-read/presenter-track'
import { py, pypath, type Brand, type Presenter } from '@social-forge/project'
import { blinks, presenter as presenterModule, type Blink, type presenter as PresenterTypes } from '@social-forge/presenter'
import { repr, round } from '@social-forge/pyformat'
import { MediaGenError } from './errors.ts'

export { BLINK, blinksOf, decoded, FILE, posesOf, track, VERSION } from '@social-forge/assets-read/presenter-track'
export type { Track } from '@social-forge/assets-read/presenter-track'

type Talking = PresenterTypes.Talking

const number = (value: number | bigint): string => (typeof value === 'bigint' ? value.toString() : repr(value))
const text = (value: string): string => py.jsonString(value, true)
const list = (items: string[]): string => `[${items.join(',')}]`

/** json.dumps(data, separators=(",", ":")) of the track. */
export function dumps(found: Track): string {
  return (
    `{"version":${VERSION},` +
    `"mouth":{"rate":${number(found.mouthRate)},"lead":${repr(found.lead)},"visemes":${list(found.visemes.map(text))}},` +
    `"bob":{"rate":${number(found.bobRate)},"envelope":${list(found.bob.map(repr))}},` +
    `"poses":${list(found.poses.map(([at, pose]) => `[${repr(at)},${text(pose)}]`))},` +
    `"${BLINK}":{"duration":${repr(found.blinkDuration)},"times":${list(found.blinks.map(repr))}}}`
  )
}

/** The track written in the voices folder `folder`, as one line of JSON. */
export function write(folder: string, found: Track): string {
  const target = pypath.join(folder, FILE)
  writeFileSync(target, dumps(found) + '\n')
  return target
}

/** The presenter track of the post `cf` in its voices folder `folder`; null without it. Stops if
 * it is older than voice.wav or timings.json or if it is not a track of this version. */
export const read: (pack: Brand, cf: string, folder: string) => Track | null = rethrownAs(MediaGenError, reader.read)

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

/** Whether a blink from `at` lasting `duration` falls on the moment `change` where the presenter
 * changes (a scene start or a pose change). */
export const onChange = blinks.onChange

/** The talking data of the scene of `slide` from `start` for `seconds`, if the slide shows her in
 * a talking pose of the post's outfit; otherwise null, and she stays still. */
export function talkingScene(pack: Brand, post: py.PyDict, slide: py.PyDict, start: number, seconds: number, found: Track, cwd: string = process.cwd()): TalkingScene | null {
  const presenter = pack.presenter
  const own = slide.get('pose')
  if (presenter === null || slide.get('presenter') === false || own === undefined) return null
  const outfit = presenterModule.outfitOf(post, presenter)!
  const pose = presenterModule.talking(presenter, outfit, py.str(own), cwd)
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
  const fixed = presenterModule.fixedPoses(presenter)
  if (fixed.includes(own)) return []
  const changes: Array<[number, Talking]> = []
  let current = own
  for (const [at, name] of found.poses) {
    if (!(start < at && at < end) || name === current || fixed.includes(name)) continue
    const pose = presenterModule.talking(presenter, outfit, name, cwd)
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
  const patches = new Map<string, PresenterTypes.Patch>()
  for (const [, name] of poses) {
    const patch = blinks.eyelids(presenter, outfit, name, cwd)
    if (patch !== null) patches.set(name, patch)
  }
  const duration = found.blinkDuration
  const times = found.blinks.filter((t) => !changes.some(([at]) => onChange(t, duration, at)))
  return blinks.inScene(patches, duration, times, start, seconds, poses)
}
