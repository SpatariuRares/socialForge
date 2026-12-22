// The audio level of a reel: the parse of the ffmpeg measure, the correction and the thresholds
// (the cases of ReelForge's tests/test_loudness.py).
import { describe, expect, it } from 'vitest'
import * as loudness from '../../src/media/loudness.ts'

// The tail of `ffmpeg -af ebur128=peak=true` on a reel rendered by HyperFrames.
const LOG = `
[Parsed_ebur128_0 @ 0x5f] Summary:

  Integrated loudness:
    I:         -18.3 LUFS
    Threshold: -28.6 LUFS

  Loudness range:
    LRA:         5.1 LU

  True peak:
    Peak:       -4.6 dBFS
`

describe('loudness', () => {
  it('reads the summary of ffmpeg', () => {
    expect(loudness.parse(LOG)).toEqual({ integrated: -18.3, peak: -4.6 })
  })

  it('a silent file has no summary', () => {
    expect(() => loudness.parse('Output #0, null\n')).toThrow(loudness.NO_SUMMARY)
  })

  it('a quiet reel gets the missing gain', () => {
    expect(loudness.gain({ integrated: -18.3, peak: -4.6 })).toBe(3.3)
  })

  it('a reel already at level stays as it is', () => {
    expect(loudness.gain({ integrated: -15.2, peak: -2.7 })).toBe(0.0)
  })

  it('level and peak out of bounds are both listed', () => {
    expect(loudness.problems({ integrated: -18.3, peak: 2.0 })).toEqual([
      'audio at -18.3 LUFS, outside -15.0 ± 1.0',
      'peak at 2.0 dBTP, at most -1.0',
    ])
  })

  it('a reel at level passes', () => {
    expect(loudness.problems({ integrated: -14.9, peak: -2.7 })).toEqual([])
  })

  it('without music only the peak counts', () => {
    expect(loudness.problems({ integrated: -16.4, peak: -3.0 }, false)).toEqual([])
    expect(loudness.problems({ integrated: -16.4, peak: 2.0 }, false)).toEqual(['peak at 2.0 dBTP, at most -1.0'])
  })

  it('the limiter is the one ReelForge applies', () => {
    expect(loudness.LIMITER).toBe('alimiter=limit=0.7:level=false:attack=1:release=60')
  })
})
