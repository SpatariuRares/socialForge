// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import NeedsAttention from '../src/publishing/components/NeedsAttention.vue'
import type { AttentionItem, CalendarPost } from '../shared/calendar'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

const scheduledDraft: CalendarPost = {
  id: calendarId('next/2026-12-21-foggy', 'carousel'), cf: 'next/2026-12-21-foggy', name: 'foggy', kind: 'carousel',
  date: '2026-12-21', state: 'planned', dateSource: 'folder', readiness: 'draft', draftSoon: true,
}
const late: CalendarPost = {
  id: calendarId('next/2026-12-18-late', 'reel'), cf: 'next/2026-12-18-late', name: 'late', kind: 'reel',
  date: '2026-12-18', state: 'planned', dateSource: 'folder', readiness: 'approved', overdue: true,
}

const mountMonth = (posts: CalendarPost[]) =>
  mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts }, attachTo: document.body })

afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('post state on the calendar', () => {
  it('shows the content state of a scheduled post instead of planned, and asks to approve a draft close to its date', () => {
    const chip = mountMonth([scheduledDraft]).get('[data-date="2026-12-21"] .post')
    expect(chip.get('.state-label').text()).toBe('Draft')
    expect(chip.get('.draft-soon').text()).toBe('Approve by Mon 21 Dec')
  })

  it('shows an overdue badge on a late post', () => {
    const chip = mountMonth([late]).get('[data-date="2026-12-18"] .post')
    expect(chip.get('.state-label').text()).toBe('Ready')
    expect(chip.get('.overdue').text()).toBe('overdue')
  })

  it('flags a carousel over 10 slides on its day and in the details, to publish by hand', async () => {
    const big: CalendarPost = { ...scheduledDraft, draftSoon: undefined, slides: 12, overSlideLimit: true }
    const wrapper = mountMonth([big])
    const mark = wrapper.get('[data-date="2026-12-21"] .post .over-slides')
    expect(mark.text()).toBe('over 10 slides: publish by hand')
    expect(mark.attributes('title')).toBe('12 slides: the Instagram API publishes at most 10, Studio cannot publish it automatically')
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    expect(wrapper.get('[aria-label="Post details"] .over-slides-note').text()).toBe(
      'Over 10 slides (12): the Instagram API publishes at most 10, so Studio cannot publish it automatically. Publish it by hand with the export below.',
    )
  })

  it('names the content state and the overdue flag in the details', async () => {
    const wrapper = mountMonth([late])
    await wrapper.get('[data-date="2026-12-18"] button.chip').trigger('click')
    const panel = wrapper.get('[aria-label="Post details"]')
    const fields = Object.fromEntries(panel.findAll('dt').map((dt, index) => [dt.text(), panel.findAll('dd')[index].text()]))
    expect(fields).toMatchObject({ State: 'Ready' })
    expect(panel.get('.overdue-note').text()).toBe('Overdue: dated before today and not published.')
  })
})

describe('publisher rounds on the calendar', () => {
  const queued: CalendarPost = {
    id: queueCalendarId('2026-12-21-harbour-post'), cf: 'harbour', name: 'harbour', kind: 'carousel', date: '2026-12-21', time: '18:30',
    state: 'queued', dateSource: 'queue', queueItem: '2026-12-21-harbour-post',
  }

  it('shows a postponed item with its reason on its day and in the details', async () => {
    const wrapper = mountMonth([{ ...queued, lastRound: { status: 'postponed', reason: 'quiet-hours', at: '2026-12-19T09:00:00.000Z' } }])
    expect(wrapper.get('[data-date="2026-12-21"] .post .postponed').text()).toBe('postponed: quiet hours')
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    expect(wrapper.get('[aria-label="Post details"] .postponed-note').text()).toBe(
      'Postponed by the publisher round of 2026-12-19T09:00:00.000Z: inside the quiet hours. The next round tries again.',
    )
  })

  it('shows a failed item with its error on its day and in the details', async () => {
    const wrapper = mountMonth([{ ...queued, lastRound: { status: 'failed', error: '400: unsupported media', at: '2026-12-19T09:00:00.000Z' } }])
    const mark = wrapper.get('[data-date="2026-12-21"] .post .state')
    expect(mark.text()).toBe('Failed')
    expect(mark.attributes('title')).toBe('400: unsupported media')
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    expect(wrapper.get('[aria-label="Post details"] .failed-note').text()).toBe(
      'Failed in the publisher round of 2026-12-19T09:00:00.000Z: 400: unsupported media. The next round tries again.',
    )
  })
})

describe('NeedsAttention', () => {
  const items: AttentionItem[] = [
    { kind: 'overdue', post: late.id, date: late.date, message: 'dated 2026-12-18 and not published' },
    { kind: 'broken-link', path: 'renders/dead-link', message: 'symbolic link to a file or folder that does not exist' },
  ]

  it('names failed and postponed queue items', () => {
    const rounds: AttentionItem[] = [
      { kind: 'publish-failed', post: late.id, date: late.date, message: 'failed in the round of 2026-12-18T12:00:00.000Z: 400' },
      { kind: 'publish-postponed', post: scheduledDraft.id, date: scheduledDraft.date, message: 'postponed in the round of 2026-12-19T09:00:00.000Z: inside the quiet hours' },
    ]
    const wrapper = mount(NeedsAttention, { props: { items: rounds, posts: [late, scheduledDraft] } })
    expect(wrapper.findAll('li').map((li) => li.text())).toEqual([
      'Failed late: failed in the round of 2026-12-18T12:00:00.000Z: 400',
      'Postponed foggy: postponed in the round of 2026-12-19T09:00:00.000Z: inside the quiet hours',
    ])
  })

  it('keeps the count in the summary and opens publication failures immediately', () => {
    const view = mount(NeedsAttention, { props: { items, posts: [late] } })
    expect(view.get('summary').text()).toBe('Needs attention (2)')
    expect(view.get('details').element.open).toBe(false)
    const failure: AttentionItem = { kind: 'publish-failed', message: 'Publication failed', post: late.id }
    const urgent = mount(NeedsAttention, { props: { items: [failure], posts: [late] } })
    expect(urgent.get('details').element.open).toBe(true)
    expect(urgent.get('li').text()).toContain('Publication failed')
  })

  it('lists each item with its kind and the post name or the path', () => {
    const wrapper = mount(NeedsAttention, { props: { items, posts: [late] } })
    expect(wrapper.get('h2').text()).toBe('Needs attention (2)')
    expect(wrapper.findAll('li').map((li) => li.text())).toEqual([
      'Overdue late: dated 2026-12-18 and not published',
      'Broken link renders/dead-link: symbolic link to a file or folder that does not exist',
    ])
  })

  it('gathers the posts without a theme into one line that names them', () => {
    const noTheme: AttentionItem[] = [
      ...items,
      { kind: 'no-theme', post: late.id, date: late.date, message: 'no theme in the ideas source' },
      { kind: 'no-theme', post: scheduledDraft.id, date: scheduledDraft.date, message: 'no theme in the ideas source' },
    ]
    const wrapper = mount(NeedsAttention, { props: { items: noTheme, posts: [late, scheduledDraft] } })
    expect(wrapper.get('h2').text()).toBe('Needs attention (4)')
    expect(wrapper.findAll('li').map((li) => li.text())).toEqual([
      'Overdue late: dated 2026-12-18 and not published',
      'Broken link renders/dead-link: symbolic link to a file or folder that does not exist',
      'No theme 2 posts without a theme: late (2026-12-18), foggy (2026-12-21)',
    ])
  })

  it('is shown by the app when the server sends attention items, and not otherwise', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts: [late], attention: items }))))
    const wrapper = mount(App)
    await flushPromises()
    expect(wrapper.get('[aria-label="Needs attention"]').text()).toContain('Overdue')

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts: [] }))))
    const empty = mount(App)
    await flushPromises()
    expect(empty.find('[aria-label="Needs attention"]').exists()).toBe(false)
  })
})
