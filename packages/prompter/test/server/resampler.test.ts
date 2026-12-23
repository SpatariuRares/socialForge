import { describe, expect, it } from 'vitest'

// The page is plain JavaScript, loaded by the browser as it is.
const { createResampler } = await import(new URL('../../page/resampler.js', import.meta.url).href)

/** One second of a tone at `rate`, through the resampler in the small blocks a microphone gives. */
function resampled(frequency: number, rate: number): Float32Array {
  const push = createResampler(rate, 16_000)
  const output: number[] = []
  for (let from = 0; from < rate; from += 128) {
    const block = Float32Array.from({ length: Math.min(128, rate - from) }, (_, index) => Math.sin((2 * Math.PI * frequency * (from + index)) / rate))
    output.push(...push(block))
  }
  return Float32Array.from(output)
}

/** The amplitude at `frequency`, away from the edges: 1 for the full tone. */
function amplitude(samples: Float32Array, frequency: number): number {
  let sine = 0
  let cosine = 0
  for (let index = 2_000; index < 14_000; index++) {
    sine += samples[index]! * Math.sin((2 * Math.PI * frequency * index) / 16_000)
    cosine += samples[index]! * Math.cos((2 * Math.PI * frequency * index) / 16_000)
  }
  return Math.hypot(sine, cosine) / 6_000
}

describe.each([44_100, 48_000, 96_000, 16_000])('the microphone at %i Hz', (rate) => {
  it('comes out at 16 kHz with the voice untouched', () => {
    for (const frequency of [200, 1_000, 4_000]) {
      const samples = resampled(frequency, rate)
      expect(Math.abs(samples.length - 16_000)).toBeLessThan(100)
      expect(amplitude(samples, frequency)).toBeCloseTo(1, 1)
    }
  })
})

it('removes what would fold back over the voice', () => {
  expect(amplitude(resampled(12_000, 48_000), 4_000)).toBeLessThan(0.001)
  expect(amplitude(resampled(10_000, 44_100), 6_000)).toBeLessThan(0.001)
})
