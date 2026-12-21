// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import { activeProfile } from '../src/shell/profile'
import type { SetupState, StoredProfile } from '../shared/setup'

const VAULT = '/Users/me/Vault'
const lake = {
  vault: VAULT,
  ideas: `${VAULT}/Page/Idee`,
  reelScripts: `${VAULT}/Page/Reel/Copioni`,
  carouselTemplate: `${VAULT}/Templates/Page - Carosello.md`,
}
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
const value = (wrapper: Awaited<ReturnType<typeof mountAt>>, name: string) => (wrapper.get(`input[name="${name}"]`).element as HTMLInputElement).value

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  document.body.innerHTML = ''
  activeProfile.apiBase = '/api'
  window.history.replaceState(null, '', '/')
})

describe('the Idea Lake paths in Settings', () => {
  it('shows the paths of the profile and saves them with it', async () => {
    const profile = stored({ ideaLake: lake })
    const posts = stubFetch({
      'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] },
      'GET /api/setup': state([profile]),
      'POST /api/setup/profiles/spat-i00': (body: StoredProfile) => ({ ...state([{ ...profile, ...body }]), saved: 'spat-i00' }),
    })
    const wrapper = await mountAt('/settings?edit=spat-i00')

    expect(wrapper.get('#idea-lake-title').text()).toBe('Idea Lake')
    expect(value(wrapper, 'ideaLake.vault')).toBe(VAULT)
    expect(value(wrapper, 'ideaLake.ideas')).toBe(lake.ideas)
    expect(value(wrapper, 'ideaLake.reelScripts')).toBe(lake.reelScripts)
    expect(value(wrapper, 'ideaLake.reelScheduled')).toBe('')
    expect(value(wrapper, 'ideaLake.carouselTemplate')).toBe(lake.carouselTemplate)

    await wrapper.get('input[name="ideaLake.reelScheduled"]').setValue(`${VAULT}/Page/Reel/Programmati`)
    await wrapper.get('input[name="ideaLake.reelScripts"]').setValue('')
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    expect(posts.at(-1)).toEqual({
      url: '/api/setup/profiles/spat-i00',
      body: expect.objectContaining({ ideaLake: { vault: VAULT, ideas: lake.ideas, reelScheduled: `${VAULT}/Page/Reel/Programmati`, carouselTemplate: lake.carouselTemplate } }),
    })
  })

  it('starts empty for a profile saved without them', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] }, 'GET /api/setup': state([stored()]) })
    const wrapper = await mountAt('/settings?edit=spat-i00')
    expect(value(wrapper, 'ideaLake.ideas')).toBe('')
    expect(value(wrapper, 'ideaLake.vault')).toBe('')
  })

  it('prefills a profile saved without them from the ideas settings Studio was started with, and saves them with it', async () => {
    const defaults = { vault: VAULT, ideas: lake.ideas }
    const profile = stored()
    const posts = stubFetch({
      'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] },
      'GET /api/setup': { ...state([profile]), ideaLakeDefaults: defaults },
      'POST /api/setup/profiles/spat-i00': (body: StoredProfile) => ({ ...state([{ ...profile, ...body }]), saved: 'spat-i00' }),
    })
    const wrapper = await mountAt('/settings?edit=spat-i00')

    expect(value(wrapper, 'ideaLake.vault')).toBe(VAULT)
    expect(value(wrapper, 'ideaLake.ideas')).toBe(lake.ideas)
    expect(value(wrapper, 'ideaLake.reelScripts')).toBe('')
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    expect(posts.at(-1)).toEqual({ url: '/api/setup/profiles/spat-i00', body: expect.objectContaining({ ideaLake: defaults }) })
  })

  it('shows the stored paths, never the ideas settings, for a profile saved with them', async () => {
    stubFetch({
      'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] },
      'GET /api/setup': { ...state([stored({ ideaLake: { ideas: lake.ideas } })]), ideaLakeDefaults: { vault: '/Elsewhere', ideas: '/Elsewhere/Idee' } },
    })
    const wrapper = await mountAt('/settings?edit=spat-i00')

    expect(value(wrapper, 'ideaLake.ideas')).toBe(lake.ideas)
    expect(value(wrapper, 'ideaLake.vault')).toBe('')
  })

  it('shows a refused path beside its own field, marked and in focus', async () => {
    const missing = `${VAULT}/Page/Reel/Gone`
    stubFetch({
      'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] },
      'GET /api/setup': state([stored({ ideaLake: lake })]),
      'POST /api/setup/profiles/spat-i00': new Error(`Reel scripts folder not found: ${missing}`),
    })
    const wrapper = await mountAt('/settings?edit=spat-i00')

    await wrapper.get('input[name="ideaLake.reelScripts"]').setValue(missing)
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    const field = wrapper.get('input[name="ideaLake.reelScripts"]')
    expect(field.attributes('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field.element)
    expect(field.element.closest('label')!.querySelector('.field-error')!.textContent).toBe(`Reel scripts folder not found: ${missing}`)
    expect(wrapper.get('input[name="ideaLake.reelScheduled"]').attributes('aria-invalid')).toBeUndefined()
    expect(wrapper.find('p.error').exists()).toBe(false)
  })

  it('tells a missing template apart from a missing folder', async () => {
    stubFetch({
      'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] },
      'GET /api/setup': state([stored({ ideaLake: lake })]),
      'POST /api/setup/profiles/spat-i00': new Error(`Carousel template file not found: ${lake.carouselTemplate}`),
    })
    const wrapper = await mountAt('/settings?edit=spat-i00')
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    const field = wrapper.get('input[name="ideaLake.carouselTemplate"]')
    expect(field.attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('input[name="ideaLake.carouselScripts"]').attributes('aria-invalid')).toBeUndefined()
  })
})
