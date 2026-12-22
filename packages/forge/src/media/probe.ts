/**
 * The media probe: what the Engine reads from a rendered video or an audio track (its audio
 * stream, its loudness, its motion) and the loudness correction of a reel. Two adapters: `FFmpeg`
 * runs ffprobe and ffmpeg through `run` (run.ts), the only place that calls them (the length of a
 * music track and the JPEG of a still go through it too); `MemoryProbe` answers from values set in
 * advance, for tests. The analysis and its thresholds stay in loudness.ts and motion.ts.
 *
 * Ported from ReelForge's reelforge/media_probe.py (contracts/media/README.md names the version).
 */

import { renameSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import * as loudness from './loudness.ts'
import type { Loudness } from './loudness.ts'
import * as motion from './motion.ts'
import type { Motion } from './motion.ts'
import { fixed, repr, round } from '../util/pyformat.ts'
import { MediaError, run, type Runner } from './run.ts'

const TARGET = loudness.TARGET

export interface MediaProbe {
  /** Whether the file has an audio stream. */
  hasAudio(media: string): Promise<boolean>
  /** The EBU R128 measure of the file. */
  loudness(media: string): Promise<Loudness>
  /** Brings the reel to the social level (`target` LUFS) in place; the measure after the
   * correction. */
  normalize(reel: string, target?: number): Promise<Loudness>
  /** The motion measures of the reel. */
  motion(reel: string): Promise<Motion>
}

/** How long the file lasts, in seconds. */
export async function duration(media: string, runner: Runner = run): Promise<number> {
  const done = await runner(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', media])
  const seconds = Number(done.stdout.toString().trim())
  if (done.stdout.toString().trim() === '' || Number.isNaN(seconds)) {
    throw new MediaError(`${media}: ffprobe gives no duration`)
  }
  return seconds
}

/** The PNG `png` as the JPEG `image`. */
export async function jpeg(png: string, image: string, runner: Runner = run): Promise<void> {
  await runner(['ffmpeg', '-loglevel', 'error', '-y', '-i', png, '-q:v', '2', image])
}

// An animated slide lasts at least LOOP_MIN seconds, in whole loops of its image, and at most
// LOOP_MAX: a short GIF plays a few times, a long clip is cut.
export const LOOP_MIN = 6.0
export const LOOP_MAX = 15.0

/** How long the slide of an animated image of `length` seconds lasts: whole loops up to
 * LOOP_MIN, never past LOOP_MAX. */
export function loopSeconds(length: number): number {
  if (length <= 0) return LOOP_MIN
  return Math.min(Math.ceil(LOOP_MIN / length - 1e-9) * length, LOOP_MAX)
}

/** The animated image `source` (a GIF or an MP4) as `loop`, a silent H.264 MP4 repeated for
 * loopSeconds, and its first frame as the PNG `poster`; how long the loop lasts. */
export async function animation(source: string, loop: string, poster: string, runner: Runner = run): Promise<number> {
  const seconds = loopSeconds(await duration(source, runner))
  await runner(['ffmpeg', '-loglevel', 'error', '-y', '-i', source, '-frames:v', '1', poster])
  await runner([
    'ffmpeg', '-loglevel', 'error', '-y', '-stream_loop', '-1', '-i', source,
    '-t', fixed(seconds, 3), '-an',
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
    '-c:v', 'libx264', '-movflags', '+faststart', loop,
  ])
  return seconds
}

/** The width and height of the first video stream of `media`; null if it has none or ffprobe
 * cannot read it. */
export async function videoSize(media: string, runner: Runner = run): Promise<[number, number] | null> {
  let found: string
  try {
    const done = await runner([
      'ffprobe', '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', media,
    ])
    found = done.stdout.toString().trim()
  } catch (error) {
    if (error instanceof MediaError && error.failed) return null
    throw error
  }
  const [width = '', height = ''] = splitOnce(found, 'x')
  return /^\d+$/.test(width) && /^\d+$/.test(height) ? [Number(width), Number(height)] : null
}

/** The transfer characteristic of the first video stream of `media` (`bt709`, `arib-std-b67` for
 * HLG, `smpte2084` for PQ); empty when it has none or ffprobe does not say. */
export async function colorTransfer(media: string, runner: Runner = run): Promise<string> {
  const done = await runner([
    'ffprobe', '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=color_transfer', '-of', 'csv=p=0', media,
  ])
  const found = done.stdout.toString().trim()
  return found === 'unknown' || found === 'N/A' ? '' : found
}

/** The arguments of ffprobe that list the streams of `kind` (`a` audio, `v` video) of `media`. */
export const streamArgs = (media: string, kind: 'a' | 'v'): ['ffprobe', ...string[]] => [
  'ffprobe', '-v', 'error', '-select_streams', kind, '-show_entries', 'stream=index', '-of', 'csv=p=0', media,
]

/** Whether `media` has a stream of `kind` (`a` audio, `v` video). */
export async function hasStream(media: string, kind: 'a' | 'v', runner: Runner = run): Promise<boolean> {
  return (await runner(streamArgs(media, kind))).stdout.toString().trim() !== ''
}

/** The list of the filters of the ffmpeg on PATH, as `ffmpeg -filters` prints it. */
export async function filters(runner: Runner = run): Promise<string> {
  return (await runner(['ffmpeg', '-hide_banner', '-filters'])).stdout.toString()
}

/** The probe on the ffprobe and ffmpeg binaries (run.ts says where it finds them). */
export class FFmpeg implements MediaProbe {
  private readonly runner: Runner
  constructor(runner: Runner = run) {
    this.runner = runner
  }

  async hasAudio(media: string): Promise<boolean> {
    const done = await this.runner([
      'ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', media,
    ])
    return done.stdout.toString().trim() !== ''
  }

  async loudness(media: string): Promise<Loudness> {
    const done = await this.runner([
      'ffmpeg', '-hide_banner', '-nostats', '-i', media, '-af', 'ebur128=peak=true', '-f', 'null', '-',
    ])
    try {
      return loudness.parse(done.stderr.toString())
    } catch (error) {
      throw new MediaError(`${media}: ${(error as Error).message}`)
    }
  }

  /** The video is copied without re-encoding it; under the minimum correction the file stays as
   * it is. A dynamic voice loses some level in the limiter: what is still missing is added again,
   * from the original audio, for at most PASSES corrections. */
  async normalize(reel: string, target: number = TARGET): Promise<Loudness> {
    const measured = await this.loudness(reel)
    let db = loudness.gain(measured, target)
    if (!db) return measured
    const extension = extname(reel)
    const louder = join(dirname(reel), `${basename(reel, extension)}.loudness${extension}`)
    let after = await this.louder(reel, louder, db)
    for (let pass = 1; pass < loudness.PASSES; pass++) {
      const missing = loudness.gain(after, target)
      if (!missing) break
      db = round(db + missing, 1)
      after = await this.louder(reel, louder, db)
    }
    renameSync(louder, reel)
    return after
  }

  /** `reel` raised by `db` under the limiter, as `louder`; its measure. */
  private async louder(reel: string, louder: string, db: number): Promise<Loudness> {
    await this.runner([
      'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', reel, '-c:v', 'copy',
      '-af', `volume=${repr(db)}dB,${loudness.LIMITER}`,
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', louder,
    ])
    return this.loudness(louder)
  }

  async motion(reel: string): Promise<Motion> {
    const seconds = await duration(reel, this.runner)
    if (seconds <= 0) throw new MediaError(`${reel}: the reel lasts ${repr(seconds)} s`)
    const scale = `fps=${motion.FPS},scale=${motion.WIDTH}:${motion.HEIGHT},format=gray`
    const gray = await this.runner(['ffmpeg', '-v', 'error', '-i', reel, '-vf', scale, '-f', 'rawvideo', '-'])
    return motion.measure(motion.changes(gray.stdout), seconds)
  }
}

/** The probe for tests: an audio stream or not, the loudness of each file (silence when unset),
 * the loudness after the correction (the one before when unset) and the motion. It keeps the
 * files it measured, the reels it normalized and the target of each correction. */
export class MemoryProbe implements MediaProbe {
  audio = true
  levels = new Map<string, Loudness>()
  corrected: Loudness | null = null
  pace: Motion = { duration: 1.0, stills: [], beats: [0.0], quiet: 0.0 }
  readonly measured: string[] = []
  readonly normalized: string[] = []
  readonly targets: number[] = []

  constructor(settings: Partial<Pick<MemoryProbe, 'audio' | 'levels' | 'corrected' | 'pace'>> = {}) {
    Object.assign(this, settings)
  }

  async hasAudio(): Promise<boolean> {
    return this.audio
  }

  async loudness(media: string): Promise<Loudness> {
    this.measured.push(media)
    return this.levels.get(media) ?? SILENCE
  }

  async normalize(reel: string, target: number = TARGET): Promise<Loudness> {
    this.normalized.push(reel)
    this.targets.push(target)
    return this.corrected ?? this.levels.get(reel) ?? SILENCE
  }

  async motion(): Promise<Motion> {
    return this.pace
  }
}

const SILENCE: Loudness = { integrated: -70.0, peak: -Infinity }

/** Python's str.partition without the separator: [before, after]. */
function splitOnce(text: string, separator: string): [string, string] {
  const at = text.indexOf(separator)
  return at < 0 ? [text, ''] : [text.slice(0, at), text.slice(at + separator.length)]
}

export const FFMPEG = new FFmpeg()
