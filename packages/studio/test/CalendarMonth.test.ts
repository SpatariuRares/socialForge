// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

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
      { id: calendarId('published/a', 'image'), cf: 'published/a', name: 'Example image', kind: 'image', date: '2026-12-20', state: 'published' },
      { id: calendarId('published/b', 'reel'), cf: 'published/b', name: 'Two on a day', kind: 'reel', date: '2026-12-20', state: 'published' },
      { id: calendarId('published/c', 'carousel'), cf: 'published/c', name: 'Next month', kind: 'carousel', date: '2027-01-05', state: 'published' },
    ] as const
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [...posts] } })

    const items = wrapper.get('[data-date="2026-12-20"]').findAll('li')
    expect(items.map((item) => item.get('.name').text())).toEqual(['Example image', 'Two on a day'])
    expect(items.map((item) => item.get('.format').text())).toEqual(['image', 'reel'])
    expect(items.map((item) => item.get('.state').text())).toEqual(['Published', 'Published'])
    expect(wrapper.get('[data-date="2026-12-19"]').findAll('li')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Next month')
    expect(wrapper.text()).not.toContain('No posts in this month.')
  })

  it('marks an off-plan post found only on Instagram', () => {
    const posts = [
      { id: calendarId('published/a', 'image'), cf: 'published/a', name: 'Planned', kind: 'image', date: '2026-12-20', state: 'published' },
      { id: calendarId('instagram/1', 'reel'), cf: 'instagram/1', name: 'DAbc', kind: 'reel', date: '2026-12-20', state: 'published', offPlan: true, permalink: 'https://www.instagram.com/reel/DAbc/' },
    ] as const
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [...posts] } })

    const [planned, offPlan] = wrapper.get('[data-date="2026-12-20"]').findAll('li')
    expect(planned.find('.off-plan').exists()).toBe(false)
    expect(planned.classes()).not.toContain('off-plan')
    expect(offPlan.classes()).toContain('off-plan')
    expect(offPlan.get('.off-plan').text()).toBe('off-plan')
    expect(offPlan.get('.format').text()).toBe('reel')
  })

  it('shows which source gave each post its date in its details', async () => {
    const posts = [
      { id: calendarId('published/a', 'image'), cf: 'published/a', name: 'A', kind: 'image', date: '2026-12-20', state: 'published', dateSource: 'publication' },
      { id: calendarId('instagram/1', 'reel'), cf: 'instagram/1', name: 'B', kind: 'reel', date: '2026-12-20', state: 'published', offPlan: true, dateSource: 'instagram' },
      { id: queueCalendarId('q'), cf: 'q', name: 'C', kind: 'reel', date: '2026-12-20', time: '12:30', state: 'queued', dateSource: 'queue' },
      { id: calendarId('out/2026-12-20-d', 'reel'), cf: 'out/2026-12-20-d', name: 'D', kind: 'reel', date: '2026-12-20', state: 'planned', dateSource: 'folder' },
    ] as const
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [...posts] } })

    const sources: string[] = []
    for (const chip of wrapper.get('[data-date="2026-12-20"]').findAll('button.chip')) {
      await chip.trigger('click')
      sources.push(wrapper.get('[aria-label="Post details"] .date-source').text())
    }
    expect(sources).toEqual([
      'publication.json',
      'Instagram',
      'queue',
      'folder name',
    ])
  })
  it('shows the time of day of a queued item', () => {
    const posts = [
      { id: queueCalendarId('q'), cf: 'q', name: 'Queued', kind: 'reel', date: '2026-12-21', time: '12:30', state: 'queued', dateSource: 'queue' },
      { id: calendarId('published/a', 'image'), cf: 'published/a', name: 'No time', kind: 'image', date: '2026-12-21', state: 'published' },
    ] as const
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [...posts] } })

    const [queued, untimed] = wrapper.get('[data-date="2026-12-21"]').findAll('li')
    expect(queued.get('.time').text()).toBe('12:30')
    expect(untimed.find('.time').exists()).toBe(false)
  })

  it('links a published outcome to its permalink, or shows its media id without one', async () => {
    const posts = [
      { id: queueCalendarId('a'), cf: 'a', name: 'Linked', kind: 'reel', date: '2026-12-21', state: 'published', published: { media: '1789', permalink: 'https://www.instagram.com/reel/DAbc/' } },
      { id: queueCalendarId('b'), cf: 'b', name: 'Media only', kind: 'reel', date: '2026-12-21', state: 'published', published: { media: '1790' } },
      { id: queueCalendarId('c'), cf: 'c', name: 'Queued', kind: 'reel', date: '2026-12-21', state: 'queued' },
    ] as const
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [...posts] } })

    const details = async (index: number) => {
      await wrapper.get('[data-date="2026-12-21"]').findAll('button.chip')[index].trigger('click')
      return wrapper.get('[aria-label="Post details"]')
    }
    const linked = await details(0)
    expect(linked.get('.media').text()).toBe('1789')
    expect(linked.get('a.permalink').attributes('href')).toBe('https://www.instagram.com/reel/DAbc/')
    const mediaOnly = await details(1)
    expect(mediaOnly.get('.media').text()).toBe('1790')
    expect(mediaOnly.find('a').exists()).toBe(false)
    const queued = await details(2)
    expect(queued.find('.media').exists()).toBe(false)
  })
})
