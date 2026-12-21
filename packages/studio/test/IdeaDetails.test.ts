// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import { activeProfile } from '../src/shell/profile'
import { IDEA_STAGES } from '../shared/ideaStages'
import type { IdeaCard, IdeaDetails, IdeaLakeData } from '../shared/ideaLake'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  activeProfile.apiBase = '/api'
  window.history.replaceState(null, '', '/')
  document.body.innerHTML = ''
})

const seed: IdeaCard = { path: 'Modelli/Idea - Seed round.md', title: 'Seed round', section: 'Modelli', stage: 'Idea', format: 'Carosello', priority: 'subito' }
const lake: IdeaLakeData = { configured: true, stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })), sections: ['Modelli'], ideas: [seed], problems: [] }
const details: IdeaDetails = {
  path: seed.path,
  title: 'Seed round',
  section: 'Modelli',
  stage: 'Idea',
  format: 'Carosello',
  source: 'https://example.com/seed',
  priority: 'subito',
  hook: 'Chi paga il seed?',
  body: '# Seed round\n\nResearch.\n',
  version: 'v1',
  obsidian: 'obsidian://open?vault=Vault&file=Idee%2FModelli%2FIdea%20-%20Seed%20round',
}

interface Call {
  method: string
  url: string
  body?: unknown
}

/** A fetch that answers the board, the note's reads (one reply each, the last repeated) and its saves. */
function stubFetch(reads: IdeaDetails[], save: (body: unknown) => Response) {
  const calls: Call[] = []
  let read = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      calls.push({ method, url, ...(init?.body !== undefined && { body: JSON.parse(String(init.body)) }) })
      if (url === '/api/ideas') return new Response(JSON.stringify(lake))
      if (url.startsWith('/api/ideas/note') && method === 'GET') return new Response(JSON.stringify(reads[Math.min(read++, reads.length - 1)]))
      if (url === '/api/ideas/note' && method === 'PUT') return save(calls[calls.length - 1].body)
      return new Response('{}', { status: 404 })
    }),
  )
  return calls
}

async function openSeed() {
  window.history.replaceState(null, '', '/ideas')
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  await wrapper.get('.idea-card button.idea-open').trigger('click')
  await flushPromises()
  return wrapper
}

const panel = (wrapper: Awaited<ReturnType<typeof openSeed>>) => wrapper.get('aside.idea-details')

describe('the details of an idea', () => {
  it("opens from its card in a side panel with the idea's fields, its body and an Open in Obsidian link", async () => {
    const calls = stubFetch([details], () => new Response('{}'))
    const wrapper = await openSeed()

    expect(calls.map((call) => call.url)).toContain('/api/ideas/note?path=Modelli%2FIdea%20-%20Seed%20round.md')
    const aside = panel(wrapper)
    expect(aside.get('h2').text()).toBe('Seed round')
    expect(aside.get('.where').text()).toBe('Modelli · Idea')
    expect((aside.get('input[name="format"]').element as HTMLInputElement).value).toBe('Carosello')
    expect((aside.get('input[name="source"]').element as HTMLInputElement).value).toBe('https://example.com/seed')
    expect((aside.get('input[name="priority"]').element as HTMLInputElement).checked).toBe(true)
    expect((aside.get('textarea[name="hook"]').element as HTMLTextAreaElement).value).toBe('Chi paga il seed?')
    expect((aside.get('textarea[name="body"]').element as HTMLTextAreaElement).value).toBe('# Seed round\n\nResearch.\n')
    expect(aside.get('a.obsidian').attributes('href')).toBe(details.obsidian)
    expect(aside.get('a.obsidian').text()).toBe('Open in Obsidian')

    await aside.get('button[aria-label="Close details"]').trigger('click')
    expect(wrapper.find('aside.idea-details').exists()).toBe(false)
    wrapper.unmount()
  })

  it('saves the changed fields and the body to the note with the version read, then shows the board anew', async () => {
    const saved: IdeaDetails = { ...details, format: 'Reel', priority: '', body: '# Seed round\n\nMore research.\n', version: 'v2' }
    const calls = stubFetch([details], () => new Response(JSON.stringify(saved)))
    const wrapper = await openSeed()
    const aside = panel(wrapper)

    await aside.get('input[name="format"]').setValue('Reel')
    await aside.get('input[name="priority"]').setValue(false)
    await aside.get('textarea[name="body"]').setValue('# Seed round\n\nMore research.\n')
    await aside.get('form').trigger('submit')
    await flushPromises()

    const put = calls.find((call) => call.method === 'PUT')
    expect(put).toEqual({
      method: 'PUT',
      url: '/api/ideas/note',
      body: { path: seed.path, version: 'v1', fields: { format: 'Reel', priority: '' }, body: '# Seed round\n\nMore research.\n' },
    })
    expect(panel(wrapper).get('[role="status"]').text()).toBe('Saved to the note.')
    expect(calls.filter((call) => call.url === '/api/ideas')).toHaveLength(2)

    // A second save sends the new version.
    await panel(wrapper).get('input[name="source"]').setValue('Il Sole 24 Ore')
    await panel(wrapper).get('form').trigger('submit')
    await flushPromises()
    expect(calls.filter((call) => call.method === 'PUT')[1].body).toEqual({ path: seed.path, version: 'v2', fields: { source: 'Il Sole 24 Ore' } })
    wrapper.unmount()
  })

  it('says the note changed outside Studio when the save is refused, and reloads the note', async () => {
    const changed: IdeaDetails = { ...details, body: '# Seed round\n\nEdited in Obsidian.\n', version: 'v9' }
    const calls = stubFetch([details, changed], () =>
      new Response(JSON.stringify({ code: 'changed-outside-studio', error: 'The note changed outside Studio since it was read: reload it before saving.' }), { status: 409 }),
    )
    const wrapper = await openSeed()

    await panel(wrapper).get('textarea[name="body"]').setValue('My edit')
    await panel(wrapper).get('form').trigger('submit')
    await flushPromises()

    expect(panel(wrapper).get('[role="alert"]').text()).toBe('This note changed outside Studio, so it was not saved. It has been reloaded: make your changes again.')
    expect((panel(wrapper).get('textarea[name="body"]').element as HTMLTextAreaElement).value).toBe('# Seed round\n\nEdited in Obsidian.\n')
    expect(calls.filter((call) => call.method === 'GET' && call.url.startsWith('/api/ideas/note'))).toHaveLength(2)

    await panel(wrapper).get('textarea[name="hook"]').setValue('New hook')
    await panel(wrapper).get('form').trigger('submit')
    await flushPromises()
    expect(calls.filter((call) => call.method === 'PUT')[1].body).toMatchObject({ version: 'v9', fields: { hook: 'New hook' } })
    wrapper.unmount()
  })

  it('says where to set the vault when there is no Obsidian link', async () => {
    const { obsidian: _, ...withoutLink } = details
    stubFetch([withoutLink], () => new Response('{}'))
    const wrapper = await openSeed()

    expect(panel(wrapper).find('a.obsidian').exists()).toBe(false)
    expect(panel(wrapper).get('.no-obsidian').text()).toBe("Set the Vault in this profile's Settings to open the note in Obsidian.")
    wrapper.unmount()
  })
})
