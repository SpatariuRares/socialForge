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

  it('says so when the calendar cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))

    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe('Could not load the calendar.')
  })
})
