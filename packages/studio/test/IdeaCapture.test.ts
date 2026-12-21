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
const board = (ideas: IdeaCard[]): IdeaLakeData => ({
  configured: true,
  stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })),
  sections: ['Modelli', 'Sicurezza'],
  ideas,
  problems: [],
})
const captured: IdeaDetails = {
  path: 'Sicurezza/Idea - Agenti.md',
  title: 'Agenti',
  section: 'Sicurezza',
  stage: 'Idea',
  format: 'Reel',
  source: 'https://example.com/agenti',
  priority: '',
  hook: 'Chi li controlla?',
  body: '# Agenti\n',
  version: 'v1',
}

interface Call {
  method: string
  url: string
  body?: unknown
}

/** A fetch that answers the board (the lakes in turn, the last repeated) and the capture. */
function stubFetch(lakes: IdeaLakeData[], capture: () => Response) {
  const calls: Call[] = []
  let read = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      calls.push({ method, url, ...(init?.body !== undefined && { body: JSON.parse(String(init.body)) }) })
      if (url === '/api/ideas' && method === 'GET') return new Response(JSON.stringify(lakes[Math.min(read++, lakes.length - 1)]))
      if (url === '/api/ideas' && method === 'POST') return capture()
      return new Response('{}', { status: 404 })
    }),
  )
  return calls
}

async function openCapture() {
  window.history.replaceState(null, '', '/ideas')
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  await wrapper.get('button.new-idea').trigger('click')
  return wrapper
}

const form = (wrapper: Awaited<ReturnType<typeof openCapture>>) => wrapper.get('form.idea-capture')
const ideaColumn = (wrapper: Awaited<ReturnType<typeof openCapture>>) => wrapper.get('.idea-column[data-stage="Idea"]')

describe('capturing a new idea', () => {
  it('sends the title, section, proposed format, source and hook, then shows the new idea in the Idea column', async () => {
    const calls = stubFetch([board([seed]), board([seed, { path: captured.path, title: 'Agenti', section: 'Sicurezza', stage: 'Idea', format: 'Reel' }])], () =>
      new Response(JSON.stringify(captured), { status: 201 }),
    )
    const wrapper = await openCapture()
    const capture = form(wrapper)

    expect(capture.findAll('select[name="section"] option').map((option) => option.text())).toEqual(['Modelli', 'Sicurezza'])
    await capture.get('input[name="title"]').setValue('Agenti')
    await capture.get('select[name="section"]').setValue('Sicurezza')
    await capture.get('input[name="format"]').setValue('Reel')
    await capture.get('input[name="source"]').setValue('https://example.com/agenti')
    await capture.get('textarea[name="hook"]').setValue('Chi li controlla?')
    await capture.trigger('submit')
    await flushPromises()

    expect(calls.find((call) => call.method === 'POST')).toEqual({
      method: 'POST',
      url: '/api/ideas',
      body: { title: 'Agenti', section: 'Sicurezza', format: 'Reel', source: 'https://example.com/agenti', hook: 'Chi li controlla?' },
    })
    expect(wrapper.get('[role="status"]').text()).toBe('"Agenti" is in the Idea column.')
    expect(ideaColumn(wrapper).text()).toContain('Agenti')
    expect((form(wrapper).get('input[name="title"]').element as HTMLInputElement).value).toBe('')
    wrapper.unmount()
  })

  it('says why a capture was refused and keeps what was typed', async () => {
    stubFetch([board([seed])], () =>
      new Response(JSON.stringify({ code: 'name-collision', error: 'An idea named "Seed round" already exists in Modelli: nothing was written.' }), { status: 409 }),
    )
    const wrapper = await openCapture()

    await form(wrapper).get('input[name="title"]').setValue('Seed round')
    await form(wrapper).trigger('submit')
    await flushPromises()

    expect(wrapper.get('form.idea-capture [role="alert"]').text()).toBe('An idea named "Seed round" already exists in Modelli: nothing was written.')
    expect((form(wrapper).get('input[name="title"]').element as HTMLInputElement).value).toBe('Seed round')
    wrapper.unmount()
  })

  it('closes with Cancel, focus back on the New idea button', async () => {
    stubFetch([board([seed])], () => new Response('{}'))
    const wrapper = await openCapture()

    await form(wrapper).get('button.cancel').trigger('click')
    await flushPromises()

    expect(wrapper.find('form.idea-capture').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('button.new-idea').element)
    wrapper.unmount()
  })
})
