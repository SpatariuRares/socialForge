// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import { activeProfile } from '../src/shell/profile'
import { IDEA_STAGES } from '../shared/ideaStages'
import type { IdeaCard, IdeaLakeData } from '../shared/ideaLake'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  activeProfile.apiBase = '/api'
  window.history.replaceState(null, '', '/')
})

const lake = (ideas: IdeaCard[], problems: { path: string; reason: string }[] = []): IdeaLakeData => ({
  configured: true,
  stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })),
  sections: [...new Set(ideas.flatMap((idea) => (idea.section ? [idea.section] : [])))],
  ideas,
  problems,
})

const seed: IdeaCard = { path: 'Modelli/Idea - Seed round.md', title: 'Seed round', section: 'Modelli', stage: 'Idea', format: 'Carosello', priority: 'subito', hook: 'Chi paga il seed?' }
const phishing: IdeaCard = { path: 'Sicurezza/Bozza - Phishing kits.md', title: 'Phishing kits', section: 'Sicurezza', stage: 'Bozza', format: 'Reel' }
const pricing: IdeaCard = { path: 'Business/Idea - Pricing.md', title: 'Pricing', section: 'Business', stage: 'Pubblicato' }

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

async function mountAt(path: string) {
  window.history.replaceState(null, '', path)
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  await flushPromises()
  return wrapper
}

/** Each column of the board: its heading and the titles of its cards. */
const columns = (wrapper: Awaited<ReturnType<typeof mountAt>>) =>
  wrapper.findAll('.idea-column').map((column) => ({
    stage: column.get('h2').text(),
    titles: column.findAll('.idea-card h3').map((title) => title.text()),
  }))

describe('the Idea Lake', () => {
  it('opens at /ideas with a column per stage of the flow, English labels, each card with its title, section, format, priority and hook', async () => {
    const paths = stubFetch({ '/api/ideas': lake([seed, phishing, { ...pricing, stage: 'Scartata' }]) })
    const wrapper = await mountAt('/ideas')

    expect(wrapper.get('h1').text()).toBe('Idea Lake')
    expect(wrapper.get('nav[aria-label="Areas"] a[aria-current="page"]').text()).toBe('Idea Lake')
    expect(columns(wrapper)).toEqual([
      { stage: 'Idea 1', titles: ['Seed round'] },
      { stage: 'Outline 1', titles: ['Phishing kits'] },
      { stage: 'Script 0', titles: [] },
      { stage: 'To shoot 0', titles: [] },
      { stage: 'Scheduled 0', titles: [] },
      { stage: 'Published 0', titles: [] },
    ])
    const card = wrapper.get('.idea-card')
    expect(card.get('.section').text()).toBe('Modelli')
    expect(card.get('.format').text()).toBe('Carosello')
    expect(card.get('.priority').text()).toBe('Subito')
    expect(card.get('.hook').text()).toBe('Chi paga il seed?')
    expect(wrapper.findAll('.idea-card')[1].find('.priority').exists()).toBe(false)
    expect(paths).toContain('/api/ideas')
    expect(paths).not.toContain('/api/calendar')
    wrapper.unmount()
  })

  it('lists the idea notes it cannot read', async () => {
    stubFetch({ '/api/ideas': lake([seed], [{ path: 'Scienza/Idea - Broken.md', reason: 'unknown stage "Forse"' }]) })
    const wrapper = await mountAt('/ideas')

    expect(wrapper.get('.idea-problems').text()).toContain('Scienza/Idea - Broken.md: unknown stage "Forse"')
    wrapper.unmount()
  })

  it('says what to set, and opens Settings, when the profile has no ideas folder, instead of an empty board', async () => {
    const reason = "No ideas folder: set Ideas, the folder of the idea notes in your vault, in this profile's Settings (STUDIO_IDEAS for a profile set up by environment variables)."
    stubFetch({ '/api/ideas': { configured: false, reason }, '/api/setup': { managed: 'env', profiles: [] } })
    const wrapper = await mountAt('/ideas')

    expect(wrapper.find('.idea-column').exists()).toBe(false)
    expect(wrapper.get('.idea-unconfigured').text()).toContain(reason)
    await wrapper.get('.idea-unconfigured a').trigger('click', { button: 0 })
    expect(window.location.pathname).toBe('/settings')
    wrapper.unmount()
  })

  it("shows the other profile's ideas after switching profile", async () => {
    const paths = stubFetch({
      '/api/profiles': { profiles: [{ id: 'spati', label: '@spat.i00' }, { id: 'auxio', label: '@auxio.it' }] },
      '/api/p/spati/ideas': lake([seed]),
      '/api/p/auxio/ideas': lake([pricing]),
    })
    const wrapper = await mountAt('/ideas')
    expect(columns(wrapper)[0].titles).toEqual(['Seed round'])

    await wrapper.get<HTMLSelectElement>('select[aria-label="Profile"]').setValue('auxio')
    await flushPromises()

    expect(columns(wrapper).flatMap((column) => column.titles)).toEqual(['Pricing'])
    expect(columns(wrapper)[5]).toEqual({ stage: 'Published 1', titles: ['Pricing'] })
    expect(paths.filter((path) => path.endsWith('/ideas'))).toEqual(['/api/p/spati/ideas', '/api/p/auxio/ideas'])
    wrapper.unmount()
  })

  it('says so when the ideas cannot be loaded', async () => {
    stubFetch({})
    const wrapper = await mountAt('/ideas')

    expect(wrapper.get('[role="alert"]').text()).toContain('The ideas cannot be loaded')
    wrapper.unmount()
  })
})
