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

const seed: IdeaCard = { path: 'Modelli/Idea - Seed round.md', title: 'Seed round', section: 'Modelli', stage: 'Idea' }
const lake: IdeaLakeData = { configured: true, stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })), sections: ['Modelli', 'Scienza'], ideas: [seed], problems: [] }
const details: IdeaDetails = { path: seed.path, title: 'Seed round', section: 'Modelli', stage: 'Idea', format: '', source: '', priority: '', hook: '', body: '# Seed round\n', version: 'v1' }
const moved: IdeaDetails = { ...details, path: 'Scienza/Idea - Seed round.md', section: 'Scienza', version: 'v2' }

function stubFetch(save: () => Response) {
  const calls: { method: string; url: string; body?: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      calls.push({ method, url, ...(init?.body !== undefined && { body: JSON.parse(String(init.body)) }) })
      if (url === '/api/ideas') return new Response(JSON.stringify(lake))
      if (url === `/api/ideas/note?path=${encodeURIComponent(seed.path)}`) return new Response(JSON.stringify(details))
      if (url === `/api/ideas/note?path=${encodeURIComponent(moved.path)}`) return new Response(JSON.stringify(moved))
      if (url === '/api/ideas/note' && method === 'PUT') return save()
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

describe("an idea's section in the details panel", () => {
  it('offers the board sections and saves a new one, which moves the note: the panel follows it', async () => {
    const calls = stubFetch(() => new Response(JSON.stringify(moved)))
    const wrapper = await openSeed()
    const select = wrapper.get('aside.idea-details select[name="section"]')
    expect(select.findAll('option').map((option) => option.text())).toEqual(['Modelli', 'Scienza'])
    expect((select.element as HTMLSelectElement).value).toBe('Modelli')

    await select.setValue('Scienza')
    await wrapper.get('aside.idea-details form.fields').trigger('submit')
    await flushPromises()

    expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ path: seed.path, version: 'v1', fields: { section: 'Scienza' } })
    expect(wrapper.get('aside.idea-details .where').text()).toBe('Scienza · Idea')
    expect(wrapper.get('aside.idea-details [role="status"]').text()).toBe('Saved to the note, now in Scienza.')
    wrapper.unmount()
  })

  it('says why a move was refused, with the server reason', async () => {
    stubFetch(() => new Response(JSON.stringify({ code: 'name-collision', error: 'An idea named "Seed round" is already in Scienza: nothing was changed.' }), { status: 409 }))
    const wrapper = await openSeed()

    await wrapper.get('aside.idea-details select[name="section"]').setValue('Scienza')
    await wrapper.get('aside.idea-details form.fields').trigger('submit')
    await flushPromises()

    expect(wrapper.get('aside.idea-details [role="alert"]').text()).toBe('The idea cannot be saved: An idea named "Seed round" is already in Scienza: nothing was changed.')
    wrapper.unmount()
  })
})
