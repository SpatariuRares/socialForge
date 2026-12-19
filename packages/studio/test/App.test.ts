// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('App', () => {
  it('shows the current month and loads the calendar from the server', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ posts: [] })))
    vi.stubGlobal('fetch', fetchMock)

    const wrapper = mount(App)
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/calendar')
    expect(wrapper.get('h1').text()).toBe('December 2026')
    expect(wrapper.get('[aria-current="date"]').attributes('data-date')).toBe('2026-12-19')
    expect(wrapper.text()).toContain('No posts in this month.')
  })

  it('shows the signals the server sends', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
    const signals = { postsPerDay: 1, emptyDays: [{ date: '2026-12-20', count: 0 }], reelQuota: 2, weeklyReels: [] }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts: [], signals }))))

    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.get('[data-date="2026-12-20"]').classes()).toContain('empty-day')
    expect(wrapper.get('.week-reels').text()).toBe('Reels this week: 0 / 2')
  })

  it('says so when the calendar cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))

    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe('Could not load the calendar.')
  })
})
