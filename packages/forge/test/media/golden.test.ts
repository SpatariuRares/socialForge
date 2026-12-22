// Every golden case of contracts/media gives what ReelForge gave: the measures, the problems and
// the report, character for character.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as loudness from '../../src/media/loudness.ts'
import * as motion from '../../src/media/motion.ts'
import type { LoudnessCase, MotionCase } from '../../../../contracts/media/golden.ts'
import { GOLDEN, golden, number } from './golden.ts'

describe('motion golden cases', () => {
  for (const item of golden<MotionCase[]>('motion.json')) {
    it(item.case, () => {
      let changed: number[]
      if ('gray_base64' in item.input) {
        changed = motion.changes(new Uint8Array(Buffer.from(item.input.gray_base64, 'base64')))
        expect(changed).toEqual(item.expected.changes)
      } else {
        changed = item.input.changed
      }
      const measured = motion.measure(changed, item.input.duration)
      const { frozen, ...measures } = item.expected.motion
      expect(measured).toEqual(measures)
      expect(motion.frozen(measured)).toBe(frozen)
      expect(motion.problems(measured)).toEqual(item.expected.problems)
      expect(motion.report(measured)).toBe(item.expected.report)
    })
  }
})

describe('loudness golden cases', () => {
  for (const item of golden<LoudnessCase[]>('loudness.json')) {
    it(item.case, () => {
      const expected = item.expected
      let found: loudness.Loudness
      if ('log' in item.input) {
        const log = readFileSync(`${GOLDEN}loudness/${item.input.log}`, 'utf8')
        if ('error' in expected) {
          expect(() => loudness.parse(log)).toThrow(expected.error)
          return
        }
        found = loudness.parse(log)
      } else {
        if (!('measured' in item.input)) throw new Error(`${item.case}: no input`)
        const given = item.input.measured
        found = { integrated: given.integrated, peak: number(given.peak) }
      }
      if ('error' in expected) throw new Error(`${item.case}: an error case needs a log`)
      expect(found).toEqual({ integrated: number(expected.loudness.integrated), peak: number(expected.loudness.peak) })
      expect(loudness.gain(found)).toBe(expected.gain)
      expect(loudness.problems(found, true)).toEqual(expected.problems.music)
      expect(loudness.problems(found, false)).toEqual(expected.problems.no_music)
      expect(loudness.report(found)).toBe(expected.report)
    })
  }
})
