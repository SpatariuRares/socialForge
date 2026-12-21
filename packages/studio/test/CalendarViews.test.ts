// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import { activeProfile } from '../src/shell/profile'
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
  it('applies a format color to matching cards in both views and remembers it only for this profile', async () => {
    const previous = activeProfile.id
    activeProfile.id = 'first'
    let view = calendar()
    try {
      await view.get('button[aria-controls="card-colors"]').trigger('click')
      await view.get('input[aria-label="Reel color"]').setValue('#d36023')
      const reelColors = () => view.findAll<HTMLElement>('.post.reel').map((card) => card.element.style.getPropertyValue('--fmt'))
      expect(reelColors()).toEqual(['#d36023', '#d36023'])
      expect(view.get('.post.image').attributes('style') ?? '').not.toContain('#d36023')
      expect(view.get('.legend .reel').attributes('style')).toContain('#d36023')
      await view.get('[aria-label="Agenda view"]').trigger('click')
      expect(reelColors()).toEqual(['#d36023', '#d36023'])
      view.unmount()
      activeProfile.id = 'second'
      view = calendar()
      expect(reelColors()).toEqual(['', ''])
      view.unmount()
      activeProfile.id = 'first'
      view = calendar()
      expect(reelColors()).toEqual(['#d36023', '#d36023'])
      await view.get('button[aria-controls="card-colors"]').trigger('click')
      await view.get('[aria-label="Reset Reel color"]').trigger('click')
      expect(reelColors()).toEqual(['', ''])
    } finally {
      view.unmount()
      activeProfile.id = previous
    }
  })

  it('assigns distinct presets automatically and swaps colors across formats, candidates and both views', async () => {
    const view = calendar()
    const entries = [{ ...posts[0], series: 'Studio tour' }, { ...posts[1], series: 'Photo diary' }, { ...posts[2], series: 'Studio tour' }]
    await view.setProps({ posts: entries, candidatePool: [{ id: 'd', name: 'Report', origin: 'brief', series: 'Other' }] })
    const accents = () => view.findAll<HTMLElement>('.post').map((card) => card.element.style.getPropertyValue('--fmt'))
    const [tour, diary] = accents()
    expect(tour).toMatch(/^#[a-f0-9]{6}$/i)
    expect(diary).not.toBe(tour)
    expect(accents()).toEqual([tour, diary, tour])
    await view.get('button[aria-controls="card-colors"]').trigger('click')
    const presets = () => view.findAll<HTMLElement>('[aria-label="Series colors"] button[aria-pressed="true"]')
    expect(new Set(presets().map((button) => button.attributes('data-color'))).size).toBe(3)
    const unused = view.findAll('[aria-label="Studio tour colors"] button').at(-1)!
    await view.get(`[aria-label="Photo diary colors"] [data-color="${unused.attributes('data-color')}"]`).trigger('click')
    expect(accents()).toEqual([tour, unused.attributes('data-color'), tour])
    await view.get('.restore').trigger('click')
    expect(accents()).toEqual([tour, diary, tour])
    await view.get(`[aria-label="Studio tour colors"] [data-color="${diary}"]`).trigger('click')
    expect(accents()).toEqual([diary, tour, diary])
    await view.get('[aria-label="Agenda view"]').trigger('click')
    expect(accents()).toEqual([diary, tour, diary])
    await view.get('button[aria-controls="card-colors"]').trigger('keydown', { key: 'Escape' })
    expect(document.activeElement).toBe(view.get('button[aria-controls="card-colors"]').element)
    view.unmount()
  })

  it('edits the series for published and queued posts without changing their state and follows the content after reload', async () => {
    const previous = activeProfile.id
    activeProfile.id = 'editor'
    const data = {
      year: 2026, month: 12, today: '2026-12-09', seriesCatalog: ['Tour', 'Weekly'],
      posts: [posts[0], { ...posts[2], cf: 'plan/2026-12-12-c', series: 'Tour' }],
    }
    const open = () => mount(CalendarMonth, { props: data })
    let view = open()
    try {
      await view.get('.post.reel .chip').trigger('click')
      const select = () => view.get<HTMLSelectElement>('#post-details select[aria-label="Editorial series"]')
      expect(select().findAll('option').map((item) => item.text())).toEqual(['No series', 'Tour', 'Weekly'])
      await select().setValue('Weekly')
      expect(view.get('.post.reel .series').text()).toContain('Weekly')
      expect(view.get('.post.reel .state').text()).toContain('Published')
      await view.get('.post.image .chip').trigger('click')
      expect(select().element.value).toBe('Tour')
      await select().setValue('')
      expect(view.find('.post.image .series').exists()).toBe(false)
      expect(view.get('.post.image .state').text()).toContain('Queued')
      expect(view.emitted('changed')).toBeUndefined()
      view.unmount()
      view = open()
      await view.setProps({ posts: [posts[0], { ...posts[2], id: 'published/c#image', cf: 'published/c', state: 'published', series: 'Tour' }] })
      expect(view.get('.post.reel .series').text()).toContain('Weekly')
      expect(view.find('.post.image .series').exists()).toBe(false)
      await view.get('.post.image .chip').trigger('click')
      await view.get('[aria-label="Restore original series"]').trigger('click')
      expect(view.get('.post.image .series').text()).toContain('Tour')
      view.unmount()
      activeProfile.id = 'another'
      view = open()
      expect(view.find('.post.reel .series').exists()).toBe(false)
    } finally {
      view.unmount()
      activeProfile.id = previous
    }
  })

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
