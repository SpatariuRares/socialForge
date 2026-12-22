/**
 * The motion of a reel, measured on the frames: the still stretches, the beats and the thresholds
 * under which the reel is slow. A render stops if one fails; a reel review reads the same measures
 * with `forge-media motion`. The frames come from the media probe (probe.ts).
 *
 * On grey frames at 10 per second and 108×192, a pixel changes if its brightness moves by more than
 * 10% from the frame before. A stretch is still when for at least 1 s less than 0.05% of the pixels
 * change (less than a word lighting up); a beat is a frame in which more than 1% changes (an
 * entrance, a sticker, a cut). The mean brightness is not enough: a sticker popping out moves it
 * less than 1%, as if it were still.
 *
 * Ported from ReelForge's reelforge/motion.py (contracts/media/README.md names the version).
 */

import { fixed, general, percent, sum } from '@social-forge/pyformat'

export const FPS = 10
export const WIDTH = 108
export const HEIGHT = 192
export const PIXEL = 25 // out of 255
export const STILL = 0.0005
export const BEAT = 0.01
export const STILL_MIN = 1.0
// The thresholds: in the first 3 s no still over 1 s, then none over 1.5 s except the closing
// (2 s, Instagram starts over), at most a quarter of the reel still, a beat at least every 3 s.
export const OPENING = 3.0
export const OPENING_STILL = 1.0
export const MAX_STILL = 1.5
export const END_STILL = 2.0
export const MAX_FROZEN = 0.25
export const MAX_QUIET = 3.0

export interface Motion {
  /** Seconds. */
  duration: number
  /** The still stretches, [begin, end] in seconds. */
  stills: Array<[number, number]>
  /** The seconds of the frames that start a run over BEAT. */
  beats: number[]
  /** The longest stretch without beats, in seconds. */
  quiet: number
}

/** How long the reel is still in all, in seconds (Python's compensated sum). */
export function frozen(measured: Motion): number {
  return sum(measured.stills.map(([begin, end]) => end - begin))
}

/** The measures from the share of pixels changed in each frame against the previous one. */
export function measure(changed: readonly number[], duration: number): Motion {
  const stills: Array<[number, number]> = []
  let start: number | null = null
  const shares = [...changed, 1.0]
  for (let n = 0; n < shares.length; n++) {
    if ((shares[n] as number) < STILL) {
      start ??= n
      continue
    }
    if (start !== null && (n - start) / FPS >= STILL_MIN) {
      stills.push([start / FPS, Math.min(n / FPS, duration)])
    }
    start = null
  }
  // The frame before the first is the last one, as Python's changed[-1] reads it.
  const beats: number[] = []
  for (let n = 0; n < changed.length; n++) {
    const before = changed[n === 0 ? changed.length - 1 : n - 1] as number
    if ((changed[n] as number) > BEAT && before <= BEAT) beats.push(n / FPS)
  }
  let quiet = 0
  let longest = 0
  for (const share of changed.slice(1)) {
    quiet = share > BEAT ? 0 : quiet + 1
    longest = Math.max(longest, quiet)
  }
  return { duration, stills, beats, quiet: longest / FPS }
}

/** The share of pixels changed in each frame against the previous one, from the grey frames
 * at FPS and WIDTH×HEIGHT; the first frame changes nothing. A frame cut short is dropped. */
export function changes(gray: Uint8Array): number[] {
  const size = WIDTH * HEIGHT
  const count = Math.floor(gray.length / size)
  const found = [0.0]
  for (let frame = 1; frame < count; frame++) {
    const before = (frame - 1) * size
    const after = frame * size
    let changedPixels = 0
    for (let i = 0; i < size; i++) {
      if (Math.abs((gray[after + i] as number) - (gray[before + i] as number)) > PIXEL) changedPixels++
    }
    found.push(changedPixels / size)
  }
  return found
}

/** The thresholds the reel fails, one line each. */
export function problems(measured: Motion): string[] {
  const found: string[] = []
  for (const [begin, end] of measured.stills) {
    const length = end - begin
    if (begin < OPENING && length > OPENING_STILL) {
      found.push(`still from ${fixed(begin, 1)} s for ${fixed(length, 1)} s in the first ${general(OPENING)} s`)
    } else if (end >= measured.duration - 1 / FPS) {
      if (length > END_STILL) found.push(`closing still for ${fixed(length, 1)} s, at most ${general(END_STILL)}`)
    } else if (length > MAX_STILL) {
      found.push(`still from ${fixed(begin, 1)} s for ${fixed(length, 1)} s, at most ${general(MAX_STILL)}`)
    }
  }
  const still = frozen(measured)
  if (still > MAX_FROZEN * measured.duration) {
    found.push(`still for ${percent(still / measured.duration)} of the reel, at most ${percent(MAX_FROZEN)}`)
  }
  if (measured.quiet > MAX_QUIET) {
    found.push(`${fixed(measured.quiet, 1)} s without a beat, at most ${general(MAX_QUIET)}`)
  }
  return found
}

/** The measures to read, for a review. */
export function report(measured: Motion): string {
  const still = frozen(measured)
  const lines = [`duration: ${fixed(measured.duration, 1)}s`]
  for (const [begin, end] of measured.stills) lines.push(`still: from ${fixed(begin, 1)}s for ${fixed(end - begin, 1)}s`)
  const longest = measured.stills.reduce((most, [begin, end]) => Math.max(most, end - begin), 0)
  lines.push(
    `still in all: ${fixed(still, 1)}s of ${fixed(measured.duration, 1)}s ` +
      `(${percent(still / measured.duration)}), the longest stretch ${fixed(longest, 1)}s`,
  )
  lines.push('beats at: ' + measured.beats.map((t) => fixed(t, 1)).join(' ') + ' s')
  lines.push(`the longest stretch without beats: ${fixed(measured.quiet, 1)}s`)
  const failed = problems(measured)
  if (failed.length) lines.push(...failed.map((problem) => `fails: ${problem}`))
  else lines.push('thresholds: pass')
  return lines.join('\n')
}
