// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import { calendarId } from '../shared/postIdentity'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const post = (cf: string, name: string, date: string) => ({ id: calendarId(cf, 'reel'), cf, name, kind: 'reel', date, state: 'planned' })

async function mountOn(posts: unknown[] = []) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
  const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ posts })))
  vi.stubGlobal('fetch', fetchMock)
  const wrapper = mount(App)
  await flushPromises()
  return { wrapper, fetchMock }
}

describe('App month navigation', () => {
  it('moves to the next month, across the year, without loading the calendar again', async () => {
    const { wrapper, fetchMock } = await mountOn([post('drafts/2027-01-05-a', 'January post', '2027-01-05')])

    await wrapper.get('button[aria-label="Next month"]').trigger('click')

    expect(wrapper.get('h1').text()).toBe('January 2027')
    expect(wrapper.get('[data-date="2027-01-05"] li .name').text()).toBe('January post')
    expect(wrapper.find('[aria-current="date"]').exists()).toBe(false)
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/calendar')).toHaveLength(1)
  })

  it('moves to the previous month', async () => {
    const { wrapper } = await mountOn()

    await wrapper.get('button[aria-label="Previous month"]').trigger('click')

    expect(wrapper.get('h1').text()).toBe('November 2026')
  })

  it('comes back to the current month with Today', async () => {
    const { wrapper } = await mountOn()

    await wrapper.get('button[aria-label="Previous month"]').trigger('click')
    await wrapper.get('button[aria-label="Previous month"]').trigger('click')
    await wrapper.get('button.today-button').trigger('click')

    expect(wrapper.get('h1').text()).toBe('December 2026')
    expect(wrapper.get('[aria-current="date"]').attributes('data-date')).toBe('2026-12-19')
  })
})
