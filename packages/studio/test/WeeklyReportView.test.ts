// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { WeeklyReport as Report } from '../shared/weeklyReport'
import WeeklyReport from '../src/analytics/WeeklyReport.vue'
import AnalyticsView from '../src/analytics/AnalyticsView.vue'

afterEach(() => {
  vi.unstubAllGlobals()
})

const week = (start: string, end: string, rows: Report['rows'] = [], unread: Report['unread'] = []) => ({
  configured: true,
  report: { week: { start, end }, rows, unread },
  brief: `# Weekly report: ${start} to ${end}`,
  problems: [],
})

const strong: Report['rows'][number] = {
  path: 'published/strong',
  format: 'reel',
  published: '2026-12-15T12:30:00+01:00',
  hook: 'Claude si sta cagando addosso?',
  permalink: 'https://www.instagram.com/reel/X/',
  day: 7,
  baseline: 4,
  metrics: { views: { value: 250, median: 100, ratio: 2.5, count: 4 }, reach: { value: 60, median: 80, ratio: 0.75, count: 4 } },
}

function stubFetch(answers: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string) => {
    const week = new URL(url, 'http://studio').searchParams.get('week') ?? ''
    return new Response(JSON.stringify(answers[week]))
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('WeeklyReport', () => {
  it('opens on the last full week and shows each post beside its median', async () => {
    const fetchMock = stubFetch({ '': week('2026-12-14', '2026-12-20', [strong]) })
    const wrapper = mount(WeeklyReport)
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/analytics/week')
    expect(wrapper.get('h2').text()).toContain('14 Dec – 20 Dec 2026')
    const row = wrapper.get('[data-post="published/strong"]')
    expect(row.text()).toContain('Claude si sta cagando addosso?')
    expect(row.text()).toContain('Day 7 · 4 earlier reels read that day')
    expect(row.get('[data-metric="views"]').text()).toContain('250')
    expect(row.get('[data-metric="views"]').text()).toContain('×2.5')
    expect(row.get('[data-metric="views"]').classes()).toContain('above')
    expect(row.get('[data-metric="reach"]').classes()).toContain('below')
    wrapper.unmount()
  })

  it('moves to the week before and back', async () => {
    const fetchMock = stubFetch({
      '': week('2026-12-14', '2026-12-20', [strong]),
      '2026-12-07': week('2026-12-07', '2026-12-13'),
      '2026-12-14': week('2026-12-14', '2026-12-20', [strong]),
    })
    const wrapper = mount(WeeklyReport)
    await flushPromises()

    await wrapper.get('button[aria-label="Previous week"]').trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/analytics/week?week=2026-12-07')
    expect(wrapper.get('h2').text()).toContain('7 Dec – 13 Dec 2026')
    expect(wrapper.text()).toContain('No post of this week has a reading yet')

    await wrapper.get('button[aria-label="Next week"]').trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/analytics/week?week=2026-12-14')
    wrapper.unmount()
  })

  it('warns once when posts have no median, because fewer than three earlier posts were read', async () => {
    const young = { ...strong, path: 'published/young', baseline: 1, metrics: { views: { value: 90, count: 1 } } }
    stubFetch({ '': week('2026-12-14', '2026-12-20', [strong, young]) })
    const wrapper = mount(WeeklyReport)
    await flushPromises()

    const warning = wrapper.get('[role="status"].no-median')
    expect(warning.text()).toContain('1 post has numbers without a median')
    expect(warning.text()).toContain('fewer than 3 earlier posts of its format had them')
    // Without a median the value shows alone.
    expect(wrapper.get('[data-post="published/young"] [data-metric="views"]').text()).toContain('no median')
    wrapper.unmount()
  })

  it('shows no warning when every post has its median', async () => {
    stubFetch({ '': week('2026-12-14', '2026-12-20', [strong]) })
    const wrapper = mount(WeeklyReport)
    await flushPromises()

    expect(wrapper.find('.no-median').exists()).toBe(false)
    wrapper.unmount()
  })

  it('names the posts of the week without a reading yet', async () => {
    stubFetch({ '': week('2026-12-14', '2026-12-20', [], [{ path: 'published/sunday', format: 'carousel', published: '2026-12-20T18:30:00+01:00' }]) })
    const wrapper = mount(WeeklyReport)
    await flushPromises()

    expect(wrapper.text()).toContain('Not read yet')
    expect(wrapper.text()).toContain('published/sunday')
    wrapper.unmount()
  })

  it('copies the brief for an AI model and says so', async () => {
    stubFetch({ '': week('2026-12-14', '2026-12-20', [strong]) })
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const wrapper = mount(WeeklyReport)
    await flushPromises()

    await wrapper.get('button.copy-brief').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith('# Weekly report: 2026-12-14 to 2026-12-20')
    expect(wrapper.get('button.copy-brief').text()).toContain('Copied')
    wrapper.unmount()
  })
})

describe('WeeklyReport when something fails', () => {
  it('keeps the week shown when the brief cannot be copied', async () => {
    stubFetch({ '': week('2026-12-14', '2026-12-20', [strong]) })
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => { throw new Error('not allowed') }) } })
    const wrapper = mount(WeeklyReport)
    await flushPromises()

    await wrapper.get('button.copy-brief').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-post="published/strong"]').exists()).toBe(true)
    expect(wrapper.get('[role="alert"]').text()).toContain('not allowed')
    wrapper.unmount()
  })

  it('keeps the arrows when a week cannot be loaded, so another week can be tried', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('week=2026-12-07') ? new Response(JSON.stringify({ error: 'boom' }), { status: 500 }) : new Response(JSON.stringify(week('2026-12-14', '2026-12-20', [strong]))),
    )
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mount(WeeklyReport)
    await flushPromises()

    await wrapper.get('button[aria-label="Previous week"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('boom')

    await wrapper.get('button[aria-label="Next week"]').trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/analytics/week?week=2026-12-14')
    wrapper.unmount()
  })
})

describe('AnalyticsView tabs', () => {
  it('shows the weekly report on its tab', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      new Response(JSON.stringify(url.startsWith('/api/analytics/week') ? week('2026-12-14', '2026-12-20', [strong]) : { configured: true, posts: [], problems: [] })),
    )
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mount(AnalyticsView)
    await flushPromises()

    await wrapper.get('button[role="tab"][aria-controls="weekly-panel"]').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/analytics/week')
    expect(wrapper.find('[data-post="published/strong"]').exists()).toBe(true)
    wrapper.unmount()
  })
})
