// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import type { CalendarPost } from '../shared/calendar'

const posts: CalendarPost[] = [
  { id: 'a', cf: 'a', name: 'Launch trailer', date: '2026-12-01', kind: 'reel', state: 'published' },
  { id: 'b', cf: 'b', name: 'Behind the scenes', date: '2026-12-09', kind: 'reel', state: 'planned', readiness: 'approved' },
  { id: 'c', cf: 'c', name: 'Launch photos', date: '2026-12-12', kind: 'image', state: 'queued' },
]

function calendar() {
  return mount(CalendarMonth, { attachTo: document.body, props: { posts, today: '2026-12-09', month: 12, year: 2026 } })
}

describe('calendar views', () => {
  it('switches between the month and agenda without losing the open post', async () => {
    const view = calendar()
    await view.get('[data-date="2026-12-09"] .chip').trigger('click')
    const agenda = view.get('[aria-label="Agenda view"]')
    await agenda.trigger('click')
    expect(agenda.attributes('aria-pressed')).toBe('true')
    expect(view.get('.agenda [aria-current="date"] .name').text()).toBe('Behind the scenes')
    expect(view.get('#post-details h2').text()).toBe('Behind the scenes')
    await view.get('[aria-label="Month view"]').trigger('click')
    expect(view.findAll('[role="grid"] .chip')).toHaveLength(3)
    expect(view.get('[aria-current="date"] .chip').attributes('aria-expanded')).toBe('true')
    await view.get('button[aria-label="Close details"]').trigger('click')
    expect(document.activeElement).toBe(view.get('[aria-current="date"] .chip').element)
    view.unmount()
  })

  it('lets Today take a keyboard user straight to the current day in a long agenda', async () => {
    const view = calendar()
    await view.get('[aria-label="Agenda view"]').trigger('click')
    await view.get('.today-button').trigger('click')
    expect(document.activeElement).toBe(view.get('[aria-current="date"]').element)
    view.unmount()
  })

  it('combines search, format and the displayed editorial state in both views and can reset an empty result', async () => {
    const view = calendar()
    const names = () => view.findAll('.chip .name').map((name) => name.text())
    await view.get('button[aria-controls="post-filters"]').trigger('click')
    await view.get('input[aria-label="Search posts"]').setValue(' LAUNCH ')
    expect(names()).toEqual(['Launch trailer', 'Launch photos'])
    await view.get('select[aria-label="Post format"]').setValue('reel')
    expect(names()).toEqual(['Launch trailer'])
    await view.get('[aria-label="Agenda view"]').trigger('click')
    expect(names()).toEqual(['Launch trailer'])
    await view.get('select[aria-label="Post state"]').setValue('ready')
    expect(names()).toEqual([])
    expect(view.text()).toContain('No matching posts')
    await view.get('input[aria-label="Search posts"]').setValue('')
    expect(names()).toEqual(['Behind the scenes'])
    await view.get('button.clear-filters').trigger('click')
    expect(names()).toEqual(['Launch trailer', 'Behind the scenes', 'Launch photos'])
    expect(view.find('.grid').exists()).toBe(false)
    view.unmount()
  })
})
