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

  it('shows each post in its day cell with its format and state', () => {
    const posts = [
      { id: 'published/a#image', cf: 'published/a', name: 'Example image', kind: 'image', date: '2026-12-20', state: 'published' },
      { id: 'published/b#reel', cf: 'published/b', name: 'Two on a day', kind: 'reel', date: '2026-12-20', state: 'published' },
      { id: 'published/c#carousel', cf: 'published/c', name: 'Next month', kind: 'carousel', date: '2027-01-05', state: 'published' },
    ] as const
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [...posts] } })

    const items = wrapper.get('[data-date="2026-12-20"]').findAll('li')
    expect(items.map((item) => item.get('.name').text())).toEqual(['Example image', 'Two on a day'])
    expect(items.map((item) => item.get('.format').text())).toEqual(['image', 'reel'])
    expect(items.map((item) => item.get('.state').text())).toEqual(['published', 'published'])
    expect(wrapper.get('[data-date="2026-12-19"]').findAll('li')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Next month')
    expect(wrapper.text()).not.toContain('No posts in this month.')
  })

  it('marks an off-plan post found only on Instagram', () => {
    const posts = [
      { id: 'published/a#image', cf: 'published/a', name: 'Planned', kind: 'image', date: '2026-12-20', state: 'published' },
      { id: 'instagram/1#reel', cf: 'instagram/1', name: 'DAbc', kind: 'reel', date: '2026-12-20', state: 'published', offPlan: true, permalink: 'https://www.instagram.com/reel/DAbc/' },
    ] as const
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [...posts] } })

    const [planned, offPlan] = wrapper.get('[data-date="2026-12-20"]').findAll('li')
    expect(planned.find('.off-plan').exists()).toBe(false)
    expect(planned.classes()).not.toContain('off-plan')
    expect(offPlan.classes()).toContain('off-plan')
    expect(offPlan.get('.off-plan').text()).toBe('off-plan')
    expect(offPlan.get('.format').text()).toBe('reel')
  })

  it('shows which source gave each post its date', () => {
    const posts = [
      { id: 'published/a#image', cf: 'published/a', name: 'A', kind: 'image', date: '2026-12-20', state: 'published', dateSource: 'publication' },
      { id: 'instagram/1#reel', cf: 'instagram/1', name: 'B', kind: 'reel', date: '2026-12-20', state: 'published', offPlan: true, dateSource: 'instagram' },
      { id: 'queue#q', cf: 'q', name: 'C', kind: 'reel', date: '2026-12-20', time: '12:30', state: 'queued', dateSource: 'queue' },
      { id: 'out/2026-12-20-d#reel', cf: 'out/2026-12-20-d', name: 'D', kind: 'reel', date: '2026-12-20', state: 'planned', dateSource: 'folder' },
    ] as const
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [...posts] } })

    const items = wrapper.get('[data-date="2026-12-20"]').findAll('li')
    expect(items.map((item) => item.get('.date-source').text())).toEqual([
      'date: publication.json',
      'date: Instagram',
      'date: queue',
      'date: folder name',
    ])
  })
})
