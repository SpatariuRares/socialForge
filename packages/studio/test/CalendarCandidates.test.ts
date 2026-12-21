// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import type { Candidate, CalendarSignals, DayCandidates } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

const signals: CalendarSignals = {
  postsPerDay: 1,
  emptyDays: [
    { date: '2026-12-20', count: 0 },
    { date: '2026-12-21', count: 0 },
  ],
  reelQuota: 2,
  weeklyReels: [],
}

const briefed: Candidate = {
  id: 'rent-or-buy',
  name: 'Renting is not throwing money away',
  origin: 'brief',
  formats: ['reel', 'carousel'],
  briefStatus: 'ready',
  blockedBy: ['winter-outfit'],
}
const draft: Candidate = { id: 'example-undated', name: 'Example without a date', origin: 'folder', cf: 'drafts/example-undated', state: 'drafts' }

const reel: Candidate = {
  id: 'evergreen',
  name: 'Evergreen tip',
  origin: 'folder',
  cf: 'approved/evergreen',
  state: 'approved',
  formats: ['reel'],
  hook: 'Nobody tells you this',
  preview: '/api/preview?id=evergreen',
}

const mountWith = (candidates?: DayCandidates[], candidatePool?: Candidate[]) =>
  mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', signals, candidates, candidatePool } })

describe('CalendarMonth candidates', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lets you browse the whole carousel after choosing a candidate from the sidebar', async () => {
    const item: Candidate = { ...draft, formats: ['reel', 'carousel'], preview: '/api/preview?id=example-undated' }
    const slides = [
      { number: 1, media: { file: 'post-1.jpg', url: '/first.jpg', kind: 'image' } },
      { number: 2, media: { file: 'post-2.mp4', url: '/second.mp4', kind: 'video' } },
      { number: 3, problem: 'post-3 is missing.' },
      { number: 4, media: { file: 'post-4.jpg', url: '/last.jpg', kind: 'image' } },
    ]
    const fetchMedia = vi.fn(async () => Response.json({ formats: [{ format: 'carousel', slides }] }))
    vi.stubGlobal('fetch', fetchMedia)
    const wrapper = mountWith([{ date: '2026-12-20', candidates: [item] }], [item])
    await wrapper.get('.show-all').trigger('click')
    const entry = wrapper.get('[aria-label="All candidates"] li button')
    expect(entry.get('img').attributes('src')).toBe(item.preview)
    expect(fetchMedia).not.toHaveBeenCalled()
    await entry.trigger('click')
    await flushPromises()

    expect(fetchMedia).toHaveBeenCalledWith('/api/post-media?cf=drafts%2Fexample-undated&format=carousel')
    const panel = wrapper.get('[aria-label="Candidate details"]')
    const viewer = panel.get('[aria-roledescription="carousel"]')
    expect(panel.findAll('img, video').map((file) => file.attributes('src'))).toEqual(['/first.jpg', '/second.mp4', '/last.jpg'])
    expect(viewer.get('[aria-label="Previous slide"]').attributes('disabled')).toBeDefined()
    expect(viewer.text()).toContain('1/4')
    await viewer.get('[aria-label="Next slide"]').trigger('click')
    expect(viewer.text()).toContain('2/4')
    await viewer.trigger('keydown', { key: 'ArrowRight' })
    expect(viewer.text()).toContain('3/4')
    expect(viewer.get('[aria-label="Slide 3 of 4"]').text()).toContain('post-3 is missing.')
    await viewer.trigger('keydown', { key: 'ArrowRight' })
    expect(viewer.text()).toContain('4/4')
    expect(viewer.get('[aria-label="Next slide"]').attributes('disabled')).toBeDefined()
    await viewer.trigger('keydown', { key: 'ArrowLeft' })
    expect(viewer.text()).toContain('3/4')
  })

  it('shows the same series before a draft has a date, including its details', async () => {
    const item = { ...draft, series: 'GitHub da salvare' }
    const wrapper = mountWith([{ date: '2026-12-20', candidates: [item] }], [item])
    const day = wrapper.get('[data-date="2026-12-20"]')
    expect(day.get('.candidates li button').text()).toContain(item.series)
    await day.get('.show-all').trigger('click')
    const entry = wrapper.get('[aria-label="All candidates"] li button')
    expect(entry.text()).toContain(item.series)
    await entry.trigger('click')
    expect(wrapper.get('[aria-label="Candidate details"]').text()).toContain(item.series)
  })

  it('keeps the selected series as a candidate becomes a planned post', async () => {
    const item = { ...draft, id: 'moss', cf: 'drafts/moss' }
    const view = mountWith([{ date: '2026-12-20', candidates: [item] }], [item])
    await view.setProps({ seriesCatalog: ['Tour'] })
    await view.get('[data-date="2026-12-20"] .candidates li button').trigger('click')
    await view.get('select[aria-label="Editorial series"]').setValue('Tour')
    expect(view.get('.candidates li .series').text()).toContain('Tour')
    await view.setProps({ posts: [{ id: 'day#moss', name: 'Moss', cf: 'planned/2026-12-21-moss', date: '2026-12-21', kind: 'carousel', state: 'planned' }] })
    expect(view.get('.post .series').text()).toContain('Tour')
    view.unmount()
  })

  it('finds rendered slides by id when a brief has no folder, format or still', async () => {
    const item: Candidate = { id: 'moss', name: 'Moss walls', origin: 'brief' }
    const slides = [
      { number: 1, media: { file: 'post-1.mp4', url: '/cover.mp4', kind: 'video' } },
      { number: 2, media: { file: 'post-2.jpg', url: '/last.jpg', kind: 'image' } },
    ]
    const fetchMedia = vi.fn(async () => Response.json({ formats: [{ format: 'carousel', slides }] }))
    vi.stubGlobal('fetch', fetchMedia)
    const wrapper = mountWith([{ date: '2026-12-20', candidates: [item] }])
    await wrapper.get('.candidates li button').trigger('click')
    await flushPromises()

    expect(fetchMedia).toHaveBeenCalledWith('/api/post-media?cf=moss&format=carousel')
    const panel = wrapper.get('[aria-label="Candidate details"]')
    expect(panel.get('video').attributes('src')).toBe('/cover.mp4')
    expect(panel.get('img').attributes('src')).toBe('/last.jpg')
  })

  it.each(['empty', 'error'])('keeps the preview for an %s carousel response', async (mode) => {
    const item: Candidate = { ...draft, formats: ['carousel'], preview: '/api/preview?id=example-undated' }
    vi.stubGlobal('fetch', vi.fn(async () => mode === 'error' ? new Response(null, { status: 500 }) : Response.json({ formats: [] })))
    const wrapper = mountWith([{ date: '2026-12-20', candidates: [item] }])
    await wrapper.get('.candidates li button').trigger('click')
    await flushPromises()

    const panel = wrapper.get('[aria-label="Candidate details"]')
    expect(panel.get('img').attributes('src')).toBe(item.preview)
    expect(panel.find('[aria-roledescription="carousel"]').exists()).toBe(false)
  })

  it('lists the candidates of each empty day', () => {
    const wrapper = mountWith([
      { date: '2026-12-20', candidates: [briefed, draft] },
      { date: '2026-12-21', candidates: [draft] },
    ], [briefed, draft])

    const items = wrapper.findAll('[data-date="2026-12-20"] .candidates li')
    expect(items.map((item) => item.get('.name').text())).toEqual(['Renting is not throwing money away', 'Example without a date'])
    expect(items[0].get('.meta').text()).toBe('brief · reel, carousel · blocked by winter-outfit')
    expect(items[1].get('.meta').text()).toBe('draft')
    expect(wrapper.findAll('[data-date="2026-12-21"] .candidates li')).toHaveLength(1)
    expect(wrapper.get('[data-date="2026-12-20"] .show-all').text()).toBe('Show all (2)')
    expect(wrapper.findAll('[data-date="2026-12-19"] .candidates')).toHaveLength(0)
  })

  it('says when an empty day has no candidate', () => {
    const wrapper = mountWith([{ date: '2026-12-20', candidates: [] }])

    expect(wrapper.get('[data-date="2026-12-20"] .no-candidates').text()).toBe('No undated draft')
  })

  it('opens a candidate in the details panel, with its hook and preview', async () => {
    const fetchMedia = vi.fn()
    vi.stubGlobal('fetch', fetchMedia)
    const wrapper = mountWith([{ date: '2026-12-20', candidates: [reel, draft] }], [reel, draft])

    await wrapper.get('[data-date="2026-12-20"] .candidates li button').trigger('click')

    const panel = wrapper.get('aside[aria-label="Candidate details"]')
    expect(panel.get('h2').text()).toBe('Evergreen tip')
    expect(panel.get('.hook').text()).toBe('Nobody tells you this')
    expect(panel.get('img').attributes('src')).toBe('/api/preview?id=evergreen')
    expect(panel.text()).toContain('approved/evergreen')
    expect(fetchMedia).not.toHaveBeenCalled()
  })

  it('shows every candidate once in a shared list, filtered by format', async () => {
    const wrapper = mountWith(
      [
        { date: '2026-12-20', candidates: [reel] },
        { date: '2026-12-21', candidates: [briefed] },
      ],
      [reel, briefed, draft],
    )

    await wrapper.get('[data-date="2026-12-21"] .show-all').trigger('click')

    const panel = wrapper.get('aside[aria-label="All candidates"]')
    const names = () => panel.findAll('li .name').map((item) => item.text())
    expect(names()).toEqual(['Evergreen tip', 'Renting is not throwing money away', 'Example without a date'])
    await panel.get('select').setValue('carousel')
    expect(names()).toEqual(['Renting is not throwing money away'])

    await panel.get('li button').trigger('click')
    expect(wrapper.get('aside[aria-label="Candidate details"] h2').text()).toBe('Renting is not throwing money away')
    expect(wrapper.find('aside[aria-label="All candidates"]').exists()).toBe(false)
  })

  it('shows the maturity badge of each candidate, on the day and in the shared list', async () => {
    const plan: Candidate = { id: 'side-hustle', name: 'Side hustle', origin: 'plan', plan: 'plans/2026-12-01.md' }
    const wrapper = mountWith([{ date: '2026-12-20', candidates: [reel, briefed, plan] }, { date: '2026-12-21', candidates: [draft] }], [reel, briefed, plan, draft])

    const dayBadges = wrapper.findAll('.candidates li .badge').map((badge) => badge.text())
    expect(dayBadges).toEqual(['approved', 'brief ready', 'brief draft', 'draft'])

    await wrapper.get('[data-date="2026-12-20"] .show-all').trigger('click')
    const panel = wrapper.get('aside[aria-label="All candidates"]')
    expect(panel.findAll('li .badge').map((badge) => badge.text())).toEqual(['approved', 'brief ready', 'brief draft', 'draft'])
  })

  it('shows the themes of each candidate on its card, and warns on the day when a post nearby has one', async () => {
    const themed: Candidate = { ...draft, id: 'bond-ladder', name: 'Bond ladder', cf: 'drafts/bond-ladder', themes: ['Investing', 'Retirement'] }
    const near: Candidate = {
      ...themed,
      sameTheme: [{ theme: 'Investing', post: calendarId('scheduled/reels/2026-12-21-index-funds', 'reel'), name: 'Index funds', date: '2026-12-21' }],
    }
    const wrapper = mountWith([{ date: '2026-12-20', candidates: [draft, near] }, { date: '2026-12-21', candidates: [themed] }], [themed, draft])

    const items = wrapper.findAll('[data-date="2026-12-20"] .candidates li')
    expect(items[0].find('.themes').exists()).toBe(false)
    expect(items[1].get('.themes').text()).toBe('Investing, Retirement')
    expect(items[1].get('.same-theme').text()).toBe('same theme as Index funds on Mon 21 Dec 2026')
    expect(wrapper.get('[data-date="2026-12-21"] .candidates li .themes').text()).toBe('Investing, Retirement')
    expect(wrapper.find('[data-date="2026-12-21"] .candidates li .same-theme').exists()).toBe(false)

    await wrapper.get('[data-date="2026-12-20"] .show-all').trigger('click')
    const panel = wrapper.get('aside[aria-label="All candidates"]')
    expect(panel.findAll('li .themes').map((item) => item.text())).toEqual(['Investing, Retirement'])
  })
})
