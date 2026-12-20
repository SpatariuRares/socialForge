import { describe, expect, it } from 'vitest'
import { monthGrid } from '../src/publishing/calendar/monthGrid'

describe('monthGrid', () => {
  it('lays out a month in Monday-first weeks, padded with days of the nearby months', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    const weeks = monthGrid(2026, 12)

    expect(weeks).toHaveLength(5)
    expect(weeks.every((week) => week.length === 7)).toBe(true)
    expect(weeks[0][0]).toEqual({ date: '2026-11-30', day: 30, inMonth: false })
    expect(weeks[0][1]).toEqual({ date: '2026-12-01', day: 1, inMonth: true })
    expect(weeks[4][3]).toEqual({ date: '2026-12-31', day: 31, inMonth: true })
    expect(weeks[4][6]).toEqual({ date: '2027-01-03', day: 3, inMonth: false })
  })

  it('handles a leap February that starts on a Monday', () => {
    // February 2027 has 28 days and starts on a Monday: exactly four weeks.
    expect(monthGrid(2027, 2)).toHaveLength(4)
    // February 2028 is a leap month starting on a Tuesday.
    const leap = monthGrid(2028, 2)
    const inMonth = leap.flat().filter((day) => day.inMonth)
    expect(inMonth).toHaveLength(29)
    expect(inMonth.at(-1)?.date).toBe('2028-02-29')
  })
})
