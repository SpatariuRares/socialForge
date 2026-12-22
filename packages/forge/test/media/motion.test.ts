// The motion thresholds of a reel: the two cases of ReelForge's tests/test_motion.py.
import { describe, expect, it } from 'vitest'
import * as motion from '../../src/media/motion.ts'

const STILL = 0.0
const SMALL = 0.002 // a line lighting up
const BEAT = 0.05

function seconds(share: number, length: number): number[] {
  return Array<number>(Math.round(length * motion.FPS)).fill(share)
}

describe('motion', () => {
  it('a slow reel lists every threshold it misses', () => {
    // Like the first reel: a still cover, then a profile slide that barely moves for 5 s.
    const changed = [
      ...seconds(BEAT, 0.5), ...seconds(STILL, 2.5), ...seconds(BEAT, 0.5), ...seconds(SMALL, 5),
      ...seconds(BEAT, 0.5), ...seconds(STILL, 1.8), ...seconds(BEAT, 0.5), ...seconds(STILL, 2.2),
    ]
    expect(motion.problems(motion.measure(changed, changed.length / motion.FPS))).toEqual([
      'still from 0.5 s for 2.5 s in the first 3 s',
      'still from 9.0 s for 1.8 s, at most 1.5',
      'closing still for 2.2 s, at most 2',
      'still for 48% of the reel, at most 25%',
      '5.0 s without a beat, at most 3',
    ])
  })

  it('a lively reel passes', () => {
    // A beat every 2 s, with lines lighting up in between; the closing still for 1 s.
    const beat = [...seconds(BEAT, 0.4), ...seconds(SMALL, 1.6)]
    const changed = [...Array.from({ length: 6 }, () => beat).flat(), ...seconds(STILL, 1)]
    const measured = motion.measure(changed, changed.length / motion.FPS)
    expect(motion.problems(measured)).toEqual([])
    expect(measured.stills).toEqual([[12.0, 13.0]])
    // The last line lighting up and the closing still: 1.6 + 1 s without beats.
    expect(measured.quiet).toBe(2.6)
  })
})
