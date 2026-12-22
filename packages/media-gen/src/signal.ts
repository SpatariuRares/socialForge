/**
 * The numpy operations of the presenter track (visemes.py), computed as numpy 2 computes them so
 * the numbers come out the same: `percentile` (the linear method and its `_lerp`), `hanning`,
 * `interp`, `rfftfreq`, and the power spectrum of `rfft` through the radix-2 FFT of
 * packages/presenter (pocketfft's rounding is not reproduced: the spectrum may differ in the last
 * bits, which only moves a threshold that falls exactly on it). The sums are numpy's pairwise sums
 * (packages/presenter numpy.ts).
 */

import { fft, numpy } from '@social-forge/presenter'

export const { pairwise, sum } = numpy

/** `np.percentile(a, q)` of a non-empty array, the default (linear) method. */
export function percentile(values: ArrayLike<number>, q: number): number {
  const sorted = Float64Array.from(values as ArrayLike<number>).sort()
  const n = sorted.length
  const quantile = q / 100
  const virtual = (n - 1) * quantile
  const previous = Math.min(Math.max(Math.floor(virtual), 0), n - 1)
  const next = Math.min(previous + 1, n - 1)
  const gamma = virtual - Math.floor(virtual)
  const a = sorted[previous]!
  const b = sorted[next]!
  const diff = b - a
  // numpy's _lerp: from below, and from above where t >= 0.5.
  return gamma >= 0.5 ? b - diff * (1 - gamma) : a + diff * gamma
}

/** `np.hanning(m)`. */
export function hanning(m: number): Float64Array {
  if (m < 1) return new Float64Array(0)
  if (m === 1) return Float64Array.of(1)
  const out = new Float64Array(m)
  for (let i = 0; i < m; i++) {
    const n = 1 - m + 2 * i
    out[i] = 0.5 + 0.5 * Math.cos((Math.PI * n) / (m - 1))
  }
  return out
}

/** `np.fft.rfftfreq(n, d)`. */
export function rfftfreq(n: number, d: number): Float64Array {
  const value = 1.0 / (n * d)
  const out = new Float64Array(Math.floor(n / 2) + 1)
  for (let i = 0; i < out.length; i++) out[i] = i * value
  return out
}

/** `np.abs(np.fft.rfft(x)) ** 2` of `x`, its length a power of two. */
export function powerSpectrum(x: Float64Array): Float64Array {
  const re = Float64Array.from(x)
  const im = new Float64Array(x.length)
  fft.transform(re, im)
  const out = new Float64Array(Math.floor(x.length / 2) + 1)
  for (let k = 0; k < out.length; k++) {
    const magnitude = Math.hypot(re[k]!, im[k]!)
    out[k] = magnitude * magnitude
  }
  return out
}

/** `np.interp(x, xp, fp)` of increasing `xp`, as numpy's compiled loop computes it. */
export function interp(x: Float64Array, xp: Float64Array, fp: Float64Array): Float64Array {
  const n = xp.length
  const out = new Float64Array(x.length)
  const left = fp[0]!
  const right = fp[n - 1]!
  if (n === 1) {
    for (let i = 0; i < x.length; i++) out[i] = x[i]! < xp[0]! ? left : x[i]! > xp[0]! ? right : fp[0]!
    return out
  }
  // numpy precomputes the slopes when xp is not longer than x.
  const slopes = n <= x.length ? new Float64Array(n - 1) : null
  if (slopes) for (let i = 0; i < n - 1; i++) slopes[i] = (fp[i + 1]! - fp[i]!) / (xp[i + 1]! - xp[i]!)
  let j = 0
  for (let i = 0; i < x.length; i++) {
    const value = x[i]!
    if (Number.isNaN(value)) {
      out[i] = value
      continue
    }
    if (value > xp[n - 1]!) {
      out[i] = right
      continue
    }
    if (value < xp[0]!) {
      out[i] = left
      continue
    }
    // The interval of `value`: xp[j] <= value < xp[j + 1], the last one for xp[n - 1].
    if (!(xp[j]! <= value && (j + 1 >= n || value < xp[j + 1]!))) {
      let low = 0
      let high = n
      while (low < high) {
        const middle = (low + high) >> 1
        if (xp[middle]! <= value) low = middle + 1
        else high = middle
      }
      j = low - 1
    }
    if (j === n - 1) out[i] = right
    else if (xp[j] === value) out[i] = fp[j]!
    else {
      const slope = slopes ? slopes[j]! : (fp[j + 1]! - fp[j]!) / (xp[j + 1]! - xp[j]!)
      let result = slope * (value - xp[j]!) + fp[j]!
      if (Number.isNaN(result)) {
        result = slope * (value - xp[j + 1]!) + fp[j + 1]!
        if (Number.isNaN(result) && fp[j] === fp[j + 1]) result = fp[j]!
      }
      out[i] = result
    }
  }
  return out
}
