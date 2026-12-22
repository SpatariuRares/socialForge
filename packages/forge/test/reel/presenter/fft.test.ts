// The template match of mouths and eyelids: the correlation through the FFT equals the direct sum.
import { describe, expect, it } from 'vitest'
import { Correlator } from '../../../src/reel/presenter/fft.ts'

describe('Correlator', () => {
  it('gives the products of the direct sum at every position where the template fits', () => {
    let seed = 7
    const next = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 255
    const [h, w, th, tw] = [23, 37, 6, 9]
    const image = Float64Array.from({ length: h * w }, next)
    const template = Float64Array.from({ length: th * tw }, next)
    const found = new Correlator(image, h, w).products(template, th, tw)
    expect(found.length).toBe((h - th + 1) * (w - tw + 1))
    for (let dy = 0; dy <= h - th; dy++) {
      for (let dx = 0; dx <= w - tw; dx++) {
        let direct = 0
        for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) direct += image[(dy + y) * w + dx + x]! * template[y * tw + x]!
        expect(Math.abs(found[dy * (w - tw + 1) + dx]! - direct)).toBeLessThan(1e-6 * Math.abs(direct) + 1e-6)
      }
    }
  })
})
