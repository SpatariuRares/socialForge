// The level of a reel comes from its model (ReelForge's tests/test_loudness.py, d3bcfa5): the
// checks of the render normalize to the target of the plan and report against it; a plan without
// one (every model but the montage) stays at the social level.
import { describe, expect, it } from 'vitest'
import * as reelChecks from '../../src/content/reel-checks.ts'
import { TARGET } from '../../src/media/loudness.ts'
import { MemoryProbe } from '../../src/media/probe.ts'

describe('the level of a reel', () => {
  it('is the target of its plan', () => {
    expect(reelChecks.facts({ music: null, voiceover: {}, loudness: -14.0 }).target).toBe(-14.0)
    expect(reelChecks.facts({ music: null, voiceover: {} }).target).toBe(TARGET)
  })

  it('is what the checks normalize to and report against', async () => {
    const probe = new MemoryProbe({ corrected: { integrated: -15.2, peak: -2.0 } })
    const montage = await reelChecks.problems('reel.mp4', reelChecks.facts({ music: null, voiceover: {}, loudness: -14.0 }), probe)
    const other = await reelChecks.problems('reel.mp4', reelChecks.facts({ music: null, voiceover: {} }), probe)
    expect(probe.targets).toEqual([-14.0, TARGET])
    expect(montage).toContain('audio at -15.2 LUFS, outside -14.0 ± 1.0')
    expect(other.filter((line) => line.startsWith('audio at'))).toEqual([])
  })
})
