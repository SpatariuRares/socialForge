// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/components/CalendarMonth.vue'
import type { CalendarSignals } from '../shared/calendar'

const signals: CalendarSignals = {
  postsPerDay: 2,
  emptyDays: [
    { date: '2026-12-20', count: 0 },
    { date: '2026-12-21', count: 1 },
  ],
  reelQuota: 2,
  weeklyReels: [
    { week: '2026-12-14', reels: 3 },
    { week: '2026-12-21', reels: 1 },
  ],
}

const mountWith = (value?: CalendarSignals) =>
  mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', signals: value } })

describe('CalendarMonth signals', () => {
  it('highlights the empty days against the posts per day target', () => {
    const wrapper = mountWith(signals)

    expect(wrapper.findAll('.day.empty-day').map((cell) => cell.attributes('data-date'))).toEqual([
      '2026-12-20',
      '2026-12-21',
    ])
    expect(wrapper.get('[data-date="2026-12-20"] .empty-note').text()).toBe('No post')
    expect(wrapper.get('[data-date="2026-12-21"] .empty-note').text()).toBe('1 of 2 posts')
    expect(wrapper.get('[data-date="2026-12-19"]').classes()).not.toContain('empty-day')
  })

  it('shows the reel count of every week against the quota', () => {
    const wrapper = mountWith(signals)

    const weeks = wrapper.findAll('.week-reels')
    expect(weeks.map((week) => week.attributes('aria-label'))).toEqual([
      'Reels this week: 0 / 2',
      'Reels this week: 0 / 2',
      'Reels this week: 3 / 2',
      'Reels this week: 1 / 2',
      'Reels this week: 0 / 2',
    ])
    expect(weeks[2].classes()).not.toContain('below-quota')
    expect(weeks[3].classes()).toContain('below-quota')
  })

  it('shows no signals when the server sends none', () => {
    const wrapper = mountWith(undefined)

    expect(wrapper.findAll('.empty-day')).toHaveLength(0)
    expect(wrapper.findAll('.week-reels')).toHaveLength(0)
  })
})
