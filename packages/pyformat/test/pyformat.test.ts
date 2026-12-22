// The numbers as Python writes and adds them, from golden/format.json (written by ReelForge's
// Python): the ties, the whole floats, the infinities and the exponents.
import { describe, expect, it } from 'vitest'
import { loopSeconds } from '../src/probe.ts'
import { fixed, general, percent, repr, round, sum } from '../src/pyformat.ts'
import type { FormatCases } from '../../../contracts/media/golden.ts'
import { golden, number } from './golden.ts'

type Pairs = FormatCases['repr']

const cases = golden<FormatCases>('format.json')
const formats: Array<[keyof FormatCases, (x: number) => string]> = [
  ['repr', repr],
  ['fixed1', (x) => fixed(x, 1)],
  ['fixed3', (x) => fixed(x, 3)],
  ['percent0', (x) => percent(x)],
  ['general', general],
]

describe('pyformat', () => {
  for (const [name, format] of formats) {
    it(`writes ${name} as Python does`, () => {
      for (const [value, text] of cases[name] as Pairs) expect([value, format(number(value))]).toEqual([value, text])
    })
  }

  it('rounds as round(x, 1) does, ties to even', () => {
    for (const [value, rounded] of cases.round1) expect(Object.is(round(value, 1), rounded) || round(value, 1) === rounded).toBe(true)
    expect(round(1.25, 1)).toBe(1.2)
    expect(Object.is(round(-0.04, 1), -0)).toBe(true)
  })

  it('adds as sum() does, compensated', () => {
    for (const [values, total] of cases.sum) expect(sum(values)).toBe(total)
    expect([1e16, 1.0, -1e16].reduce((a, b) => a + b)).not.toBe(sum([1e16, 1.0, -1e16]))
  })

  it('lasts loop_seconds as media_probe.loop_seconds does', () => {
    for (const [length, seconds] of cases.loop_seconds) expect(loopSeconds(length)).toBe(seconds)
  })
})
