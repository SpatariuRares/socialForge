// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/components/CalendarMonth.vue'

describe('CalendarMonth', () => {
  it('shows the month title, the weekdays and one cell per day of the grid', () => {
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19' } })

    expect(wrapper.get('h1').text()).toBe('December 2026')
    expect(wrapper.findAll('[role="columnheader"]').map((cell) => cell.text())).toEqual([
      'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun',
    ])
    expect(wrapper.findAll('[role="gridcell"]')).toHaveLength(35)
  })

  it('marks today and the days outside the month', () => {
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19' } })

    const today = wrapper.get('[aria-current="date"]')
    expect(today.attributes('data-date')).toBe('2026-12-19')
    expect(wrapper.get('[data-date="2026-11-30"]').classes()).toContain('outside')
  })

  it('says the calendar is empty when there are no posts', () => {
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19' } })

    expect(wrapper.text()).toContain('No posts in this month.')
  })
})
