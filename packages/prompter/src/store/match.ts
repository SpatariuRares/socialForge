/**
 * Finds where two recordings of the same sounds overlap. The microphones differ in level, tone and
 * noise, so the samples are never compared: only how loud a few bands of the voice are, 100 times
 * a second, and how that changes. Every offset is tried.
 */

/** Samples a second of the recordings compared: enough for the bands below. */
export const MATCH_RATE = 8000
/** Values a second of a profile, and samples between them. */
const RATE = 100
const HOP = MATCH_RATE / RATE
const WINDOW = 256
/** Edges, in Hz, of the bands compared: the voice, without the hum below and the hiss above. */
const BANDS = [200, 400, 700, 1100, 1700, 2600, 3800]
/** Seconds that must overlap for an offset to count (half of the shorter recording, if less). */
const OVERLAP = 5
/** Seconds on each side of the best offset that belong to the same peak. */
const PEAK = 1
/**
 * A match is clear from this correlation and this confidence on. Measured on pieces of 5 to 65
 * seconds of a real take, with a second microphone simulated: pieces that do not overlap stay
 * under one or the other, pieces that do pass both unless the noise is several times the voice.
 */
const MIN_CORRELATION = 0.2
const MIN_CONFIDENCE = 0.45

export interface Match {
  /** Seconds to add to a time of the session to have the time of the clip. */
  offset: number
  /** 0 to 1: how far the best offset stands above the best of the others, which are chance. */
  confidence: number
  clear: boolean
}

/** How loud each band is over time, comparable between microphones: mean 0, deviation 1. */
export type Profile = Float64Array[]

/** An FFT of `size` values, a power of two, in place. */
function fftOf(size: number): (re: Float64Array, im: Float64Array) => void {
  const cos = Float64Array.from({ length: size / 2 }, (_, n) => Math.cos((2 * Math.PI * n) / size))
  const sin = Float64Array.from({ length: size / 2 }, (_, n) => -Math.sin((2 * Math.PI * n) / size))
  return (re, im) => {
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (i < j) {
        const [real, imaginary] = [re[i]!, im[i]!]
        re[i] = re[j]!
        im[i] = im[j]!
        re[j] = real
        im[j] = imaginary
      }
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half)
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const a = start + k
          const b = a + half
          const c = cos[k * step]!
          const s = sin[k * step]!
          const x = re[b]! * c - im[b]! * s
          const y = re[b]! * s + im[b]! * c
          re[b] = re[a]! - x
          im[b] = im[a]! - y
          re[a]! += x
          im[a]! += y
        }
      }
    }
  }
}

const windowFft = fftOf(WINDOW)
const HANN = Float64Array.from({ length: WINDOW }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / WINDOW))
const EDGES = BANDS.map((hertz) => Math.round((hertz * WINDOW) / MATCH_RATE))

/** The profile of mono samples at MATCH_RATE, of any scale. */
export function profileOf(samples: ArrayLike<number>): Profile {
  const frames = Math.max(0, Math.floor((samples.length - WINDOW) / HOP) + 1)
  const power = EDGES.slice(1).map(() => new Float64Array(frames))
  const re = new Float64Array(WINDOW)
  const im = new Float64Array(WINDOW)
  for (let frame = 0; frame < frames; frame++) {
    for (let n = 0; n < WINDOW; n++) re[n] = samples[frame * HOP + n]! * HANN[n]!
    im.fill(0)
    windowFft(re, im)
    power.forEach((band, b) => {
      for (let bin = EDGES[b]!; bin < EDGES[b + 1]!; bin++) band[frame]! += re[bin]! ** 2 + im[bin]! ** 2
    })
  }
  return power.map(standard)
}

/** The power of a band as loudness, without its slow changes (the automatic gain of a phone) and its level. */
function standard(power: Float64Array): Float64Array {
  const sum = new Float64Array(power.length + 1)
  // The floor keeps digital silence, which some microphones write between words, from outweighing the voice.
  const floor = (power.reduce((total, value) => total + value, 0) / power.length) * 1e-3 + Number.MIN_VALUE
  const loud = power.map((value) => Math.log(value + floor))
  loud.forEach((value, n) => (sum[n + 1] = sum[n]! + value))
  const quick = loud.map((value, n) => {
    const from = Math.max(0, n - RATE)
    const to = Math.min(loud.length, n + RATE + 1)
    return value - (sum[to]! - sum[from]!) / (to - from)
  })
  const deviation = Math.sqrt(quick.reduce((total, value) => total + value * value, 0) / quick.length)
  return deviation > 1e-6 ? quick.map((value) => value / deviation) : quick.fill(0)
}

/** Σ session[t] · clip[t + lag] over every band; a negative lag is at the end of the result. */
function correlation(session: Profile, clip: Profile, size: number): Float64Array {
  const fft = fftOf(size)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  session.forEach((band, b) => {
    const [aRe, aIm, bRe, bIm] = [new Float64Array(size), new Float64Array(size), new Float64Array(size), new Float64Array(size)]
    aRe.set(band)
    bRe.set(clip[b]!)
    fft(aRe, aIm)
    fft(bRe, bIm)
    // conj(A · conj(B)): a forward transform of it is the inverse of conj(A) · B, but for the scale.
    for (let k = 0; k < size; k++) {
      re[k]! += aRe[k]! * bRe[k]! + aIm[k]! * bIm[k]!
      im[k]! += aIm[k]! * bRe[k]! - aRe[k]! * bIm[k]!
    }
  })
  fft(re, im)
  return re.map((value) => value / size)
}

/** The energy of the profile up to each frame. */
function energyOf(profile: Profile): Float64Array {
  const sum = new Float64Array((profile[0]?.length ?? 0) + 1)
  for (let n = 0; n < sum.length - 1; n++) sum[n + 1] = sum[n]! + profile.reduce((total, band) => total + band[n]! ** 2, 0)
  return sum
}

export function match(session: Profile, clip: Profile): Match {
  const lengths = [session[0]!.length, clip[0]!.length] as const
  const least = Math.max(1, Math.min(OVERLAP * RATE, Math.min(...lengths) / 2))
  const products = correlation(session, clip, 2 ** Math.ceil(Math.log2(lengths[0] + lengths[1] + 1)))
  const energy = [energyOf(session), energyOf(clip)] as const

  const correlationAt = (lag: number): { value: number; frames: number } => {
    const from = Math.max(0, -lag)
    const to = Math.min(lengths[0], lengths[1] - lag)
    if (to - from < least) return { value: 0, frames: 0 }
    const shared = Math.sqrt((energy[0][to]! - energy[0][from]!) * (energy[1][to + lag]! - energy[1][from + lag]!))
    return { value: shared > 1e-6 ? products.at(lag)! / shared : 0, frames: to - from }
  }
  // Chance correlates a short overlap better than a long one, by the square root of its length.
  const scoreAt = (lag: number): number => {
    const { value, frames } = correlationAt(lag)
    return value * Math.sqrt(frames)
  }
  const bestOf = (near: (lag: number) => boolean): { lag: number; score: number } => {
    let best = { lag: 0, score: 0 }
    for (let lag = -lengths[0] + 1; lag < lengths[1]; lag++) {
      const score = near(lag) ? scoreAt(lag) : 0
      if (score > best.score) best = { lag, score }
    }
    return best
  }

  const best = bestOf(() => true)
  if (best.score === 0) return { offset: 0, confidence: 0, clear: false }
  const others = bestOf((lag) => Math.abs(lag - best.lag) > PEAK * RATE)
  const confidence = 1 - others.score / best.score
  // The top of the parabola through the best offset and the two beside it: finer than a hop.
  const [before, top, after] = [-1, 0, 1].map((step) => correlationAt(best.lag + step).value) as [number, number, number]
  const curve = before - 2 * top + after
  const shift = curve < 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * curve))) : 0
  return { offset: (best.lag + shift) / RATE, confidence, clear: top >= MIN_CORRELATION && confidence >= MIN_CONFIDENCE }
}
