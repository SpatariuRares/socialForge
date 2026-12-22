/**
 * The presenter track step (ReelForge's visemes.py): after the final audio, voice.wav analysed
 * once into the presenter track, which the render reads to lip sync the talking poses.
 * `forge-media-gen presenter-track <name>` writes, in the voices folder of the post, next to
 * voice.wav, presenter-track.json (its format: presenter-track.ts).
 *
 * One viseme per frame of the mouth (`rate` per second, frame i shown from i/rate - lead): `rest`
 * (the pose's own mouth) in silence, `closed` on short dips, `fv` on fricatives, `small` when
 * quiet, `round` / `open` / `wide` when louder, by the brightness of the voice (spectral centroid).
 * The bob envelope, one level from 0 to 1 per frame at i/rate, is the talking bob. `poses` are the
 * pose changes inside the scenes (pose-track.ts); the blinks (packages/presenter blinks.ts) go
 * under `blink`. Same voice.wav, timings and post, same track, byte for byte.
 *
 * Derived from build-presenter.py of Talking Explainer
 * (https://github.com/brewed-ops/talking-explainer), MIT License, Copyright (c) 2026 Kenneth
 * Villar, through ReelForge's reimplementation: the voice envelope with its gate and its fast
 * attack and slow release, and the visemes from the loudness and the spectral centroid of each
 * frame, with their thresholds and the de-flicker.
 */

import { pypath, type Brand, type Config } from '../project/index.ts'
import { blinks } from './presenter/index.ts'
import { round } from '../util/pyformat.ts'
import { MediaGenError } from '../images/errors.ts'
import { poses as poseTrack } from './pose-track.ts'
import { write, type Track } from './presenter-track.ts'
import { hanning, interp, pairwise, percentile, powerSpectrum, rfftfreq, sum } from './signal.ts'
import { fileNames, startsOf, voicesFolder } from './voiceover.ts'
import { read as readWav, WaveError } from './wav.ts'

/** The rate of the analysis, as Talking Explainer: the voice at 16 kHz, 15 frames per second, the
 * mouth shown 30 ms before its sound, a window of 1024 samples for the spectrum. */
export const SAMPLE_RATE = 16000
export const RATE = 15
export const LEAD = 0.03
export const WINDOW = 1024
/** The bob: the level under this fraction of the loud voice is silence; how fast it follows a
 * rise and a fall. */
export const GATE = 0.12
export const ATTACK = 0.6
export const RELEASE = 0.25
/** The visemes: a frame above this fraction of the loud voice is voiced; a silence this many
 * frames long rests the mouth, a shorter one closes it; above this frequency a sound is hissed. */
export const VOICED = 0.1
export const REST_FRAMES = 4
export const HISS = 3500
export const FV_LEVEL = 0.55
export const SMALL_LEVEL = 0.3

/** The presenter track of the post `cf` from its voice.wav, written next to it; stops without
 * voice.wav. */
export function presenterTrack(config: Config, pack: Brand, cf: string, content: string): string {
  const folder = voicesFolder(config, cf, content)
  const wav = pypath.join(folder, fileNames(pack).wav)
  if (!pypath.isFile(wav)) throw new MediaGenError(`${cf}: no ${wav}, the presenter track needs the Voiceover (the \`voice\` skill)`)
  const x = samples(wav)
  const poses = poseTrack(config, pack, cf, content)
  const blink = blinked(pack, cf, folder, x.length / SAMPLE_RATE, poses)
  const track: Track = {
    mouthRate: 15n,
    lead: LEAD,
    visemes: visemes(x),
    bobRate: 15n,
    bob: envelope(x),
    blinkDuration: blink.duration,
    blinks: blink.times,
    poses,
  }
  return write(folder, track)
}

/** The blinks of the track, seeded by the post, away from the scene starts of timings.json and
 * from the pose changes `poses`. */
export function blinked(pack: Brand, cf: string, folder: string, seconds: number, poses: Array<[number, string]>): { duration: number; times: number[] } {
  const timings = pypath.join(folder, fileNames(pack).timings)
  const starts = pypath.isFile(timings) ? startsOf(timings, seconds) : []
  const changes = poses.map(([at]) => at)
  const unique = [...new Set([...starts, ...changes])].sort((a, b) => a - b)
  return blinks.track(cf, seconds, unique)
}

/** voice.wav as mono samples from -1 to 1 at 16 kHz; stops if it is not a 16-bit PCM WAV. */
export function samples(wav: string): Float64Array {
  let audio
  try {
    audio = readWav(wav)
  } catch (error) {
    if (error instanceof WaveError) throw new MediaGenError(`${wav}: not a WAV (${error.message})`)
    throw error
  }
  const { sampleWidth: width, channels, rate } = audio
  if (width !== 2) throw new MediaGenError(`${wav}: ${8 * width}-bit samples, the presenter track reads 16-bit PCM`)
  const count = Math.floor(audio.data.length / 2 / channels)
  let x: Float64Array = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    // reshape(-1, channels).mean(axis=1): the channels added in order, then divided.
    let total = 0
    for (let c = 0; c < channels; c++) total += audio.data.readInt16LE((i * channels + c) * 2) / 32768
    x[i] = total / channels
  }
  if (rate !== SAMPLE_RATE) {
    const times = new Float64Array(pyRoundInt((x.length * SAMPLE_RATE) / rate))
    for (let i = 0; i < times.length; i++) times[i] = i / SAMPLE_RATE
    const at = new Float64Array(x.length)
    for (let i = 0; i < x.length; i++) at[i] = i / rate
    x = interp(times, at, x)
  }
  return x
}

/** Python's round() of a float to an int: ties to even. */
function pyRoundInt(x: number): number {
  const floor = Math.floor(x)
  const diff = x - floor
  if (diff > 0.5) return floor + 1
  if (diff < 0.5) return floor
  return floor % 2 === 0 ? floor : floor + 1
}

/** The loudness of each frame of `hop` samples: sqrt of the mean of the squares (pairwise). */
function frameRms(x: Float64Array, hop: number, n: number): Float64Array {
  const rms = new Float64Array(n)
  const squares = new Float64Array(hop)
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < hop; k++) squares[k] = x[i * hop + k]! * x[i * hop + k]!
    rms[i] = Math.sqrt(pairwise(squares, 0, hop) / hop)
  }
  return rms
}

/** np.clip(rms / (np.percentile(rms, 95) + 1e-9), 0, 1) */
function levels(rms: Float64Array): Float64Array {
  const loud = percentile(rms, 95) + 1e-9
  return rms.map((value) => Math.min(Math.max(value / loud, 0), 1))
}

/** The bob: the loudness of each frame over the loud voice, gated, with a fast attack and a
 * slower release, to 3 decimals. */
export function envelope(x: Float64Array): number[] {
  const hop = Math.floor(SAMPLE_RATE / RATE)
  const n = Math.floor(x.length / hop)
  if (!n) return []
  const level = levels(frameRms(x, hop, n))
  for (let i = 0; i < n; i++) if (level[i]! < GATE) level[i] = 0
  const smooth = new Float64Array(n)
  for (let i = 1; i < n; i++) {
    const k = level[i]! > smooth[i - 1]! ? ATTACK : RELEASE
    smooth[i] = smooth[i - 1]! + k * (level[i]! - smooth[i - 1]!)
  }
  return [...smooth].map((value) => round(value, 3) + 0)
}

/** One viseme per frame, from its loudness, its spectral centroid and its share of hiss. */
export function visemes(x: Float64Array): string[] {
  const hop = Math.floor(SAMPLE_RATE / RATE)
  const n = Math.floor(x.length / hop)
  if (!n) return []
  const window = hanning(WINDOW)
  const freqs = rfftfreq(WINDOW, 1 / SAMPLE_RATE)
  const centroid = new Float64Array(n)
  const hiss = new Float64Array(n)
  const segment = new Float64Array(WINDOW)
  const weighted = new Float64Array(freqs.length)
  for (let i = 0; i < n; i++) {
    const middle = i * hop + Math.floor(hop / 2)
    const from = Math.max(0, middle - WINDOW / 2)
    const to = Math.min(x.length, middle + WINDOW / 2)
    segment.fill(0)
    for (let k = from; k < to; k++) segment[k - from] = x[k]! * window[k - from]!
    // np.pad leaves zeros after a short segment; zero × window is zero.
    const power = powerSpectrum(segment)
    const total = sum(power) + 1e-12
    for (let k = 0; k < power.length; k++) weighted[k] = power[k]! * freqs[k]!
    centroid[i] = sum(weighted) / total
    const high: number[] = []
    for (let k = 0; k < power.length; k++) if (freqs[k]! > HISS) high.push(power[k]!)
    hiss[i] = sum(high) / total
  }
  const level = levels(frameRms(x, hop, n))
  const voiced = [...level].map((value) => value > VOICED)
  if (!voiced.some(Boolean)) return new Array<string>(n).fill('rest')
  const voicedCentroid = [...centroid].filter((_, i) => voiced[i])
  const voicedHiss = [...hiss].filter((_, i) => voiced[i])
  const c30 = percentile(voicedCentroid, 30)
  const c70 = percentile(voicedCentroid, 70)
  const h80 = percentile(voicedHiss, 80)
  const shapes: string[] = []
  for (let i = 0; i < n; i++) {
    if (!voiced[i]) {
      let end = i
      while (end < n && !voiced[end]) end++
      let begin = i
      while (begin > 0 && !voiced[begin - 1]) begin--
      shapes.push(end - begin >= REST_FRAMES ? 'rest' : 'closed')
    } else if (hiss[i]! > h80 && level[i]! < FV_LEVEL) shapes.push('fv')
    else if (level[i]! < SMALL_LEVEL) shapes.push('small')
    else if (centroid[i]! < c30) shapes.push('round')
    else if (centroid[i]! > c70) shapes.push('wide')
    else shapes.push('open')
  }
  // A one-frame island reads as flicker (closures excepted).
  for (let i = 1; i < n - 1; i++) {
    if (shapes[i - 1] === shapes[i + 1] && shapes[i + 1] !== shapes[i] && shapes[i] !== 'closed') shapes[i] = shapes[i - 1]!
  }
  return shapes
}
