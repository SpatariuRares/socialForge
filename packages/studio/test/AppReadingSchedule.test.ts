// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import { activeProfile } from '../src/shell/profile'
import type { SetupState, StoredProfile } from '../shared/setup'

const stored = (extra: Partial<StoredProfile> = {}): StoredProfile => ({
  id: 'spat-i00',
  handle: 'spat.i00',
  timeZone: 'Europe/Rome',
  project: '/Users/me/dev/spAttI',
  folders: { content: '/Users/me/dev/spAttI/content' },
  ...extra,
})
const state = (profiles: StoredProfile[]): SetupState => ({ managed: 'studio', file: '/x/profiles.json', profiles, timeZone: 'Europe/Rome' })

/** A fetch answering by method and path; every POST is recorded with its body. */
function stubFetch(replies: Record<string, unknown>) {
  const posts: { url: string; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.split('?')[0]
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (init?.method === 'POST') posts.push({ url: path, body })
      const reply = replies[`${init?.method ?? 'GET'} ${path}`]
      if (reply === undefined) return new Response('{}', { status: 404 })
      const value = typeof reply === 'function' ? reply(body) : reply
      if (value instanceof Error) return new Response(JSON.stringify({ error: value.message }), { status: 422 })
      return new Response(JSON.stringify(value))
    }),
  )
  return posts
}

async function mountAt(path: string) {
  window.history.replaceState(null, '', path)
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  await flushPromises()
  return wrapper
}
/** The schedules Settings offers, by label, and the one checked. */
const schedules = (wrapper: Awaited<ReturnType<typeof mountAt>>) =>
  wrapper.findAll('input[name="readingSchedule"]').map((input) => [input.element.closest('label')!.textContent!.trim(), (input.element as HTMLInputElement).checked])

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  document.body.innerHTML = ''
  activeProfile.apiBase = '/api'
  window.history.replaceState(null, '', '/')
})

describe('the reading schedule in Settings', () => {
  it('shows the profile\'s schedule and saves the one chosen with it', async () => {
    const profile = stored({ readingSchedule: '2-7-28' })
    const posts = stubFetch({
      'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] },
      'GET /api/setup': state([profile]),
      'POST /api/setup/profiles/spat-i00': (body: StoredProfile) => ({ ...state([{ ...profile, ...body }]), saved: 'spat-i00' }),
    })
    const wrapper = await mountAt('/settings?edit=spat-i00')

    expect(wrapper.get('#insights-title').text()).toBe('Insights')
    expect(schedules(wrapper)).toEqual([
      ['2, 7 and 28 days', true],
      ['24 hours, 72 hours and 7 days', false],
    ])

    await wrapper.get('input[name="readingSchedule"][value="1-3-7"]').setValue(true)
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    expect(posts.at(-1)).toEqual({ url: '/api/setup/profiles/spat-i00', body: expect.objectContaining({ readingSchedule: '1-3-7' }) })
  })

  it('shows 24h/72h/7d checked for a profile that reads at those times', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] }, 'GET /api/setup': state([stored({ readingSchedule: '1-3-7' })]) })
    const wrapper = await mountAt('/settings?edit=spat-i00')
    expect(schedules(wrapper)).toEqual([
      ['2, 7 and 28 days', false],
      ['24 hours, 72 hours and 7 days', true],
    ])
  })

  it('starts at 2, 7 and 28 days for a new profile', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [] }, 'GET /api/setup': state([]) })
    const wrapper = await mountAt('/settings')
    expect(schedules(wrapper)).toEqual([
      ['2, 7 and 28 days', true],
      ['24 hours, 72 hours and 7 days', false],
    ])
  })
})
