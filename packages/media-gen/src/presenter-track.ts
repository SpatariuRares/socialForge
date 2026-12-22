/**
 * The Presenter track file, next to voice.wav in the voices folder of the post (ReelForge's
 * presenter_track.py): written by the presenter track step (visemes.ts) and read back with its
 * version check by the reader of packages/assets-read, given again here with MediaGenError. The
 * render reads it to lip sync the talking poses; for each reel scene it asks for the talking data
 * (talkingScene, in packages/assets-read and given again here): the visemes, the bob, the pose
 * changes and the blinks within the scene, with their rules: the cover and closing poses are
 * fixed, and no blink falls on a pose change.
 *
 * One line of JSON with Python's separators and numbers (an int rate stays `15`, a float level is
 * `0.0`); the same track gives the same file, byte for byte.
 */

import { writeFileSync } from 'node:fs'
import { rethrownAs } from '@social-forge/assets-read'
import * as reader from '@social-forge/assets-read/presenter-track'
import { BLINK, VERSION, FILE, type Track } from '@social-forge/assets-read/presenter-track'
import { py, pypath, type Brand, type Presenter } from '@social-forge/project'
import type { Blink } from '@social-forge/assets-read/blinks'
import type { Talking } from '@social-forge/assets-read/presenter'
import { repr } from '@social-forge/pyformat'
import { MediaGenError } from './errors.ts'

export { BLINK, blinksOf, decoded, FILE, posesOf, track, VERSION } from '@social-forge/assets-read/presenter-track'
export type { Track } from '@social-forge/assets-read/presenter-track'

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

/** The talking presenter of one scene, resolved from the presenter track: packages/assets-read's,
 * stopping here with MediaGenError. */
export type { TalkingScene } from '@social-forge/assets-read/presenter-track'
export { onChange } from '@social-forge/assets-read/blinks'

/** The talking data of the scene of `slide` from `start` for `seconds`, if the slide shows her in
 * a talking pose of the post's outfit; otherwise null, and she stays still. */
export const talkingScene: (pack: Brand, post: py.PyDict, slide: py.PyDict, start: number, seconds: number, found: Track, cwd?: string) => reader.TalkingScene | null = rethrownAs(MediaGenError, reader.talkingScene)

/** The changes of the pose track inside the scene, only to the other talking poses of the
 * outfit, never in or to the cover and closing poses. */
export const poseChanges: (presenter: Presenter, outfit: string, own: string, start: number, end: number, found: Track, cwd?: string) => Array<[number, Talking]> = rethrownAs(MediaGenError, reader.poseChanges)

/** The blinks of the track that fall in the scene while she is in a talking pose with an eyelid
 * patch, never within blinks.AWAY of one of her pose changes; null if there are none. */
export const sceneBlinks: (presenter: Presenter, outfit: string, own: string, changes: Array<[number, Talking]>, start: number, seconds: number, found: Track, cwd?: string) => Blink | null = rethrownAs(MediaGenError, reader.sceneBlinks)
