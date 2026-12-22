/**
 * The loudness of a reel after the render: the EBU R128 measure of ffmpeg and the correction
 * towards the social level. HyperFrames mixes music and effects without bringing them to a level:
 * the reels came out around -18 LUFS, quieter than the others in the feed. The binaries run in
 * the media probe (probe.ts).
 *
 * Ported from ReelForge's reelforge/loudness.py (contracts/media/README.md names the version).
 */

import { repr, round } from '../util/pyformat.ts'

// The social level: Instagram and TikTok sit between -16 and -14 integrated LUFS. A model may
// declare its own target (Model.loudness): a montage of the author's voice sits at -14.
export const TARGET = -15.0
export const TOLERANCE = 1.0
// The highest true peak allowed, in dBTP: above it, the AAC encoding of the socials distorts.
export const PEAK_MAX = -1.0
// The ceiling of the limiter, in amplitude (-3.1 dBFS): under PEAK_MAX even after the AAC
// re-encoding, which raises the peaks by 1-2 dB (with 0.84 a reel came out at +2 dBTP).
export const LIMIT = 0.7
// Under this correction, in dB, the file stays as it is: one re-encoding less.
export const MIN_GAIN = 0.3
// How many corrections normalize makes at most: the limiter takes level back from a dynamic
// voice (a lavalier take loses 6-7 dB of +27), so each pass adds what is still missing.
export const PASSES = 4
// The limiter of the correction, after the gain: it keeps the peaks under LIMIT.
export const LIMITER = `alimiter=limit=${repr(LIMIT)}:level=false:attack=1:release=60`

const INTEGRATED = /Integrated loudness:\s+I:\s+(-?[\d.]+|-inf) LUFS/
const TRUE_PEAK = /True peak:\s+Peak:\s+(-?[\d.]+|-inf) dBFS/

export interface Loudness {
  /** LUFS. */
  integrated: number
  /** dBTP. */
  peak: number
}

/** The reason `parse` gives when the log has no summary. */
export const NO_SUMMARY = 'no EBU R128 summary: does the file have an audio track?'

/** The summary that `ffmpeg -af ebur128=peak=true` writes at the end; throws `Error(NO_SUMMARY)`
 * without one. */
export function parse(log: string): Loudness {
  const integrated = INTEGRATED.exec(log)
  const peak = TRUE_PEAK.exec(log)
  if (!integrated || !peak) throw new Error(NO_SUMMARY)
  return { integrated: decibels(integrated[1] as string), peak: decibels(peak[1] as string) }
}

/** How many dB are missing to the social level (`target`); 0 if the reel is already close. */
export function gain(measured: Loudness, target: number = TARGET): number {
  const missing = target - measured.integrated
  return Math.abs(missing) < MIN_GAIN ? 0.0 : round(missing, 1)
}

/** What is off against the social level `target`. Without music the reel has only short sound
 * effects: their integrated loudness cannot reach the social level under the limiter, so only
 * the peak counts. */
export function problems(measured: Loudness, music = true, target: number = TARGET): string[] {
  const found: string[] = []
  if (music && Math.abs(measured.integrated - target) > TOLERANCE) {
    found.push(`audio at ${repr(measured.integrated)} LUFS, outside ${repr(target)} ± ${repr(TOLERANCE)}`)
  }
  if (measured.peak > PEAK_MAX) found.push(`peak at ${repr(measured.peak)} dBTP, at most ${repr(PEAK_MAX)}`)
  return found
}

export function report(measured: Loudness): string {
  return `audio: ${repr(measured.integrated)} LUFS, peak ${repr(measured.peak)} dBTP`
}

/** A number of the ffmpeg summary, as Python's float() reads it. */
function decibels(text: string): number {
  return text === '-inf' ? -Infinity : Number(text)
}
