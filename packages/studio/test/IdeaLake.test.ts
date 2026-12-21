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

  it('narrows the board by section, proposed format and priority, the filters combined, and clears them', async () => {
    const deepfake: IdeaCard = { path: 'Sicurezza/Idea - Deepfake calls.md', title: 'Deepfake calls', section: 'Sicurezza', stage: 'Idea', format: 'Carosello', priority: 'subito' }
    const audit: IdeaCard = { path: 'Sicurezza/Idea - Audit.md', title: 'Audit', section: 'Sicurezza', stage: 'Idea', format: 'Carosello' }
    stubFetch({ '/api/ideas': lake([seed, phishing, deepfake, audit]) })
    const wrapper = await mountAt('/ideas')
    const titles = () => columns(wrapper).flatMap((column) => column.titles)

    const section = wrapper.get<HTMLSelectElement>('.idea-filters select[name="section"]')
    expect(section.findAll('option').map((option) => option.text())).toEqual(['All sections', 'Modelli', 'Sicurezza'])
    const format = wrapper.get<HTMLSelectElement>('.idea-filters select[name="format"]')
    expect(format.findAll('option').map((option) => option.text())).toEqual(['All formats', 'Carosello', 'Reel'])

    await section.setValue('Sicurezza')
    expect(titles()).toEqual(['Deepfake calls', 'Audit', 'Phishing kits'])
    await format.setValue('Carosello')
    expect(titles()).toEqual(['Deepfake calls', 'Audit'])
    await wrapper.get('.idea-filters select[name="priority"]').setValue('subito')
    expect(titles()).toEqual(['Deepfake calls'])
    await wrapper.get('.idea-filters select[name="priority"]').setValue('none')
    expect(titles()).toEqual(['Audit'])

    await wrapper.get('.idea-filters button.clear').trigger('click')
    expect(titles()).toEqual(['Seed round', 'Deepfake calls', 'Audit', 'Phishing kits'])
    expect(section.element.value).toBe('')
    expect(wrapper.find('.idea-filters button.clear').exists()).toBe(false)
    wrapper.unmount()
  })

  it('finds an idea by its title among more than a hundred, with the filters', async () => {
    const many: IdeaCard[] = Array.from({ length: 120 }, (_, index) => ({ path: `Modelli/Idea - Topic ${index}.md`, title: `Topic ${index}`, section: 'Modelli', stage: 'Idea' }))
    const deepfake: IdeaCard = { path: 'Sicurezza/Idea - Deepfake calls.md', title: 'Deepfake calls', section: 'Sicurezza', stage: 'Da girare' }
    stubFetch({ '/api/ideas': lake([...many, deepfake, phishing]) })
    const wrapper = await mountAt('/ideas')
    expect(wrapper.findAll('.idea-card')).toHaveLength(122)

    await wrapper.get('.idea-filters input[type="search"]').setValue('  deepFAKE ')
    expect(columns(wrapper).flatMap((column) => column.titles)).toEqual(['Deepfake calls'])
    expect(columns(wrapper)[3]).toEqual({ stage: 'To shoot 1', titles: ['Deepfake calls'] })

    await wrapper.get('.idea-filters input[type="search"]').setValue('topic 11')
    expect(columns(wrapper)[0].titles).toEqual(['Topic 11', 'Topic 110', 'Topic 111', 'Topic 112', 'Topic 113', 'Topic 114', 'Topic 115', 'Topic 116', 'Topic 117', 'Topic 118', 'Topic 119'])
    await wrapper.get('.idea-filters select[name="section"]').setValue('Sicurezza')
    expect(wrapper.findAll('.idea-card')).toHaveLength(0)

    await wrapper.get('.idea-filters button.clear').trigger('click')
    expect(wrapper.get<HTMLInputElement>('.idea-filters input[type="search"]').element.value).toBe('')
    expect(wrapper.findAll('.idea-card')).toHaveLength(122)
    wrapper.unmount()
  })

  it('keeps the ideas On hold apart from the columns, each with when to pick it up again', async () => {
    const quantum: IdeaCard = { path: 'Modelli/Idea - Quantum chips.md', title: 'Quantum chips', section: 'Modelli', stage: 'In attesa di novità', resumeIf: 'Google annuncia Willow 2' }
    const waiting: IdeaCard = { path: 'Sicurezza/Idea - Waiting.md', title: 'Waiting', section: 'Sicurezza', stage: 'In attesa di novità' }
    stubFetch({ '/api/ideas': lake([seed, quantum, waiting]) })
    const wrapper = await mountAt('/ideas')

    expect(columns(wrapper).flatMap((column) => column.titles)).toEqual(['Seed round'])
    const onHold = wrapper.get('.idea-on-hold')
    expect(onHold.get('h2').text()).toBe('On hold 2')
    expect(onHold.findAll('.idea-card h3').map((title) => title.text())).toEqual(['Quantum chips', 'Waiting'])
    expect(onHold.findAll('.idea-card')[0].get('.resume-if').text()).toBe('Pick up again if: Google annuncia Willow 2')
    expect(onHold.findAll('.idea-card')[1].find('.resume-if').exists()).toBe(false)

    await wrapper.get('.idea-filters select[name="section"]').setValue('Sicurezza')
    expect(wrapper.get('.idea-on-hold').findAll('.idea-card h3').map((title) => title.text())).toEqual(['Waiting'])
    wrapper.unmount()
  })

  it('hides the Discarded ideas until the toggle is on, and then shows them with their reason', async () => {
    const crypto: IdeaCard = { path: 'Modelli/Idea - Crypto ETF.md', title: 'Crypto ETF', section: 'Modelli', stage: 'Scartata', reason: 'Già fatto da tutti' }
    stubFetch({ '/api/ideas': lake([seed, crypto]) })
    const wrapper = await mountAt('/ideas')
    const shown = () => wrapper.findAll('.idea-card h3').map((title) => title.text())

    expect(shown()).toEqual(['Seed round'])
    expect(wrapper.find('.idea-discarded').exists()).toBe(false)
    const toggle = wrapper.get<HTMLInputElement>('.idea-filters input[name="discarded"]')
    expect(toggle.element.checked).toBe(false)

    await toggle.setValue(true)
    const discarded = wrapper.get('.idea-discarded')
    expect(discarded.get('h2').text()).toBe('Discarded 1')
    expect(discarded.get('.idea-card h3').text()).toBe('Crypto ETF')
    expect(discarded.get('.discard-reason').text()).toBe('Discarded because: Già fatto da tutti')
    expect(columns(wrapper).flatMap((column) => column.titles)).toEqual(['Seed round'])

    await wrapper.get('.idea-filters input[type="search"]').setValue('seed')
    expect(wrapper.get('.idea-discarded').findAll('.idea-card')).toHaveLength(0)

    await toggle.setValue(false)
    expect(wrapper.find('.idea-discarded').exists()).toBe(false)
    wrapper.unmount()
  })

  it('says so when the ideas cannot be loaded', async () => {
    stubFetch({})
    const wrapper = await mountAt('/ideas')

    expect(wrapper.get('[role="alert"]').text()).toContain('The ideas cannot be loaded')
    wrapper.unmount()
  })
})
