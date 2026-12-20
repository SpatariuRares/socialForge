import { describe, expect, it } from 'vitest'
import { offsetIn, todayIn } from '../shared/timeZone'

describe('offsetIn', () => {
  it('gives the offset of a wall time in a named time zone, summer time included', () => {
    expect(offsetIn('Europe/Rome', '2026-12-21', '12:30')).toBe(60)
    expect(offsetIn('Europe/Rome', '2026-07-01', '12:30')).toBe(120)
    expect(offsetIn('America/New_York', '2026-12-21', '12:30')).toBe(-300)
    expect(offsetIn('Asia/Kolkata', '2026-12-21', '09:00')).toBe(330)
    expect(offsetIn('UTC', '2026-12-21', '09:00')).toBe(0)
  })

  it('uses the offset in force after the change on the day the clocks move', () => {
    // Rome moves to summer time at 02:00 on 2026-03-29.
    expect(offsetIn('Europe/Rome', '2026-03-29', '01:30')).toBe(60)
    expect(offsetIn('Europe/Rome', '2026-03-29', '03:30')).toBe(120)
  })

  it("falls back to this machine's offset without a time zone", () => {
    const machine = -new Date(2026, 11, 21, 12, 30).getTimezoneOffset()
    expect(offsetIn(undefined, '2026-12-21', '12:30')).toBe(machine)
  })
})

describe('todayIn', () => {
  it('gives the date in a named time zone', () => {
    const now = new Date('2026-12-20T23:30:00Z')
    expect(todayIn('Europe/Rome', now)).toBe('2026-12-21')
    expect(todayIn('America/New_York', now)).toBe('2026-12-20')
  })

  it("gives this machine's date without a time zone", () => {
    const now = new Date(2026, 11, 20, 23, 30)
    expect(todayIn(undefined, now)).toBe('2026-12-20')
  })
})
