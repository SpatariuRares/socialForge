// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import PostDetails from '../src/publishing/components/PostDetails.vue'
import { activeProfile } from '../src/shell/profile'
import type { CalendarPost } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'
import { offeredPost } from './offered'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
  activeProfile.apiBase = '/api'
  activeProfile.timeZone = undefined
})

const post = (cf: string, name: string, extra: Partial<CalendarPost> = {}): CalendarPost => ({
  id: calendarId(cf, 'reel'),
  cf,
  name,
  kind: 'reel',
  date: '2026-12-21',
  state: 'planned',
  ...extra,
})
const twoProfiles = { profiles: [{ id: 'spati', label: '@spat.i00' }, { id: 'auxio', label: '@auxio.it' }] }

/** A fetch that answers each path with its body and records the paths asked. */
function stubFetch(replies: Record<string, unknown>) {
  const paths: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      paths.push(url)
      const path = url.split('?')[0]
      return path in replies ? new Response(JSON.stringify(replies[path])) : new Response('{}', { status: 404 })
    }),
  )
  return paths
}

async function mountApp() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
  const wrapper = mount(App)
  await flushPromises()
  await flushPromises()
  return wrapper
}

const names = (wrapper: Awaited<ReturnType<typeof mountApp>>) => wrapper.findAll('.calendar li .name').map((name) => name.text())

describe('the profile selector', () => {
  it("shows the first profile's calendar, then only the other's after switching", async () => {
    const paths = stubFetch({
      '/api/profiles': twoProfiles,
      '/api/p/spati/calendar': { posts: [post('approved/2026-12-21-spati-post', 'Spati post')] },
      '/api/p/auxio/calendar': { posts: [post('approved/2026-12-21-auxio-post', 'Auxio post')] },
    })
    const wrapper = await mountApp()

    const select = wrapper.get<HTMLSelectElement>('select[aria-label="Profile"]')
    expect(select.findAll('option').map((option) => [option.attributes('value'), option.text()])).toEqual([
      ['spati', '@spat.i00'],
      ['auxio', '@auxio.it'],
    ])
    expect(select.element.value).toBe('spati')
    expect(names(wrapper)).toEqual(['Spati post'])

    await select.setValue('auxio')
    await flushPromises()

    expect(names(wrapper)).toEqual(['Auxio post'])
    expect(paths).not.toContain('/api/calendar')
    expect(paths.filter((path) => path.endsWith('/calendar'))).toEqual(['/api/p/spati/calendar', '/api/p/auxio/calendar'])
    wrapper.unmount()
  })

  it('opens the profile chosen last time', async () => {
    localStorage.setItem('studio:profile', 'auxio')
    stubFetch({
      '/api/profiles': twoProfiles,
      '/api/p/auxio/calendar': { posts: [post('approved/2026-12-21-auxio-post', 'Auxio post')] },
    })
    const wrapper = await mountApp()

    expect(wrapper.get<HTMLSelectElement>('select[aria-label="Profile"]').element.value).toBe('auxio')
    expect(names(wrapper)).toEqual(['Auxio post'])
    wrapper.unmount()
  })

  it('shows a single profile as its handle, not a selector, and its routes stay as they were', async () => {
    const paths = stubFetch({
      '/api/profiles': { profiles: [{ id: 'default', label: '@example.page' }] },
      '/api/calendar': { posts: [post('approved/2026-12-21-only', 'Only post')] },
    })
    const wrapper = await mountApp()

    expect(wrapper.find('select[aria-label="Profile"]').exists()).toBe(false)
    expect(wrapper.find('.only-profile').text()).toContain('@example.page')
    expect(names(wrapper)).toEqual(['Only post'])
    expect(paths).toContain('/api/calendar')
    wrapper.unmount()
  })

  it("cleans up the queue of the open profile only", async () => {
    const paths = stubFetch({
      '/api/profiles': twoProfiles,
      '/api/p/auxio/calendar': {
        posts: [post('approved/2026-12-01-gone', 'Gone', { state: 'published', queueItem: 'gone-reel', date: '2026-12-01' })],
        scheduling: { times: [] },
      },
      '/api/p/auxio/cleanup/preview': { items: [] },
    })
    localStorage.setItem('studio:profile', 'auxio')
    const wrapper = await mountApp()

    await wrapper.get('button.cleanup').trigger('click')
    await flushPromises()

    expect(paths).toContain('/api/p/auxio/cleanup/preview')
    expect(paths.some((path) => path.startsWith('/api/p/spati') || path.startsWith('/api/cleanup'))).toBe(false)
    wrapper.unmount()
  })
})

describe("the schedule control in a profile's time zone", () => {
  it("sends the day and time to the profile's API, which writes them with the profile's offset", async () => {
    const requests: { url: string; body?: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push({ url, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })
        return new Response(JSON.stringify({ slots: [], problems: [], warnings: [] }))
      }),
    )
    activeProfile.apiBase = '/api/p/auxio'
    activeProfile.timeZone = 'America/New_York'
    const approved = post('approved/2027-03-05-harbour-lights', 'Harbour lights', { date: '2027-03-05', readiness: 'approved', dateSource: 'folder' })
    const wrapper = mount(PostDetails, { props: { post: offeredPost(approved, { scheduling: { times: ['12:30'] }, today: '2027-03-01' }), scheduling: { times: ['12:30'] }, today: '2027-03-01' } })
    await flushPromises()

    await wrapper.get('input[type="time"]').setValue('12:30')
    await flushPromises()

    expect(requests.map((request) => request.url.split('?')[0])).toContain('/api/p/auxio/schedule/slots')
    expect(requests.at(-1)).toEqual({ url: '/api/p/auxio/schedule/check', body: { post: approved.id, day: '2027-03-05', time: '12:30' } })
  })
})
