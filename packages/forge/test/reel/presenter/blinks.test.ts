// The blinks of the talking presenter (the library tests of tests/test_blinks.py of ReelForge;
// the presenter track step and the render are not part of this package).
import { describe, expect, it } from 'vitest'
import * as blinks from '../../../src/reel/presenter/blinks.ts'
import { round } from '../../../src/util/pyformat.ts'

const [EARLIEST, LATEST] = blinks.FIRST

describe('BlinkTest', () => {
  it('test_the_first_blink_is_drawn_from_the_post_too', () => {
    const seeds = ['faro', 'sole', ...Array.from({ length: 8 }, (_, n) => `post-${n}`)]
    const firsts = new Map(seeds.map((seed) => [seed, blinks.track(seed, 20.0, []).times[0]!]))
    for (const [seed, first] of firsts) {
      expect(EARLIEST <= first && first <= LATEST, `${seed} ${first}`).toBe(true)
      expect(blinks.track(seed, 20.0, []).times[0]).toBe(first)
    }
    expect(new Set(firsts.values()).size).toBeGreaterThan(1)
  })
})

describe('OnChangeTest', () => {
  it('test_a_blink_falls_on_a_change_when_it_starts_or_ends_near_it', () => {
    expect(blinks.onChange(2.0, 0.25, 2.5)).toBe(true) // ends 0.25 s before it
    expect(blinks.onChange(2.0, 0.25, 1.75)).toBe(true) // starts 0.25 s after it
    expect(blinks.onChange(2.0, 0.25, 3.0)).toBe(false)
    expect(blinks.onChange(2.0, 0.25, 1.5)).toBe(false)
  })

  it('test_the_track_moves_a_blink_off_a_change_by_the_same_rule', () => {
    // A change 0.25 s after the first blink of this seed: the blink moves to just after it.
    const free = blinks.track('seed', 10, []).times
    const near = round(free[0]! + 0.25, 2)
    const moved = blinks.track('seed', 10, [near]).times
    expect(blinks.onChange(free[0]!, blinks.DURATION, near)).toBe(true)
    expect(moved[0]).toBe(round(near + blinks.AWAY + 0.01, 2))
  })
})
