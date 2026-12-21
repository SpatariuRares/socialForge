// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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

const seed: IdeaCard = { path: 'Modelli/Idea - Seed round.md', title: 'Seed round', section: 'Modelli', stage: 'Idea', version: 'c1' }
const old: IdeaCard = { path: 'Modelli/Idea - Old news.md', title: 'Old news', section: 'Modelli', stage: 'Scartata', reason: 'già fatto', version: 'c1' }
const lake: IdeaLakeData & { configured: true } = { configured: true, stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })), sections: ['Modelli'], ideas: [seed, old], problems: [] }
const detailsOf = (card: IdeaCard, version = 'v1'): IdeaDetails => ({
  path: card.path,
  title: card.title,
  section: card.section,
  stage: card.stage,
  format: '',
  source: '',
  priority: '',
  hook: '',
  body: '',
  version,
})

interface Call {
  method: string
  url: string
  body?: unknown
}

/** A fetch that answers the board, each note's read, and the stage changes with `move`. */
function stubFetch(move: (body: { path: string; stage: string }) => Response) {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = init?.body !== undefined ? JSON.parse(String(init.body)) : undefined
      calls.push({ method, url, ...(body !== undefined && { body }) })
      if (url === '/api/ideas') return new Response(JSON.stringify(lake))
      if (url.startsWith('/api/ideas/note?path=')) {
        const path = decodeURIComponent(url.slice('/api/ideas/note?path='.length))
        return new Response(JSON.stringify(detailsOf(lake.ideas.find((idea) => idea.path === path)!)))
      }
      if (url === '/api/ideas/stage' && method === 'POST') return move(body)
      return new Response('{}', { status: 404 })
    }),
  )
  return calls
}

const moved = (body: { path: string; stage: string }) => new Response(JSON.stringify({ ...detailsOf(lake.ideas.find((idea) => idea.path === body.path)!, 'v2'), stage: body.stage }))

async function mountLake() {
  window.history.replaceState(null, '', '/ideas')
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  await flushPromises()
  return wrapper
}

const card = (wrapper: VueWrapper, path: string) => wrapper.get(`.idea-card[data-path="${path}"]`)

async function drag(wrapper: VueWrapper, path: string, target: string) {
  const data: Record<string, string> = {}
  const transfer = { setData: vi.fn((type: string, value: string) => (data[type] = value)), getData: vi.fn((type: string) => data[type] ?? ''), effectAllowed: '', dropEffect: '' }
  await card(wrapper, path).trigger('dragstart', { dataTransfer: transfer })
  await wrapper.get(target).trigger('dragover', { dataTransfer: transfer })
  await wrapper.get(target).trigger('drop', { dataTransfer: transfer })
  await flushPromises()
}

const stagePosts = (calls: Call[]) => calls.filter((call) => call.url === '/api/ideas/stage').map((call) => call.body)

describe('changing the stage of an idea', () => {
  it('moves a card dragged to another column, with the version of the note the card was read at, and loads the board anew', async () => {
    const calls = stubFetch(moved)
    const wrapper = await mountLake()

    expect(card(wrapper, seed.path).attributes('draggable')).toBe('true')
    await drag(wrapper, seed.path, '.idea-column[data-stage="Bozza"]')

    // The card's own version: the note is not read again, so a note changed since the board loaded is refused, never moved as it is now.
    expect(stagePosts(calls)).toEqual([{ path: seed.path, version: 'c1', stage: 'Bozza' }])
    expect(calls.filter((call) => call.url.startsWith('/api/ideas/note'))).toEqual([])
    expect(wrapper.get('.idea-lake [role="status"]').text()).toBe('Seed round moved to Outline.')
    expect(calls.filter((call) => call.url === '/api/ideas')).toHaveLength(2)
    wrapper.unmount()
  })

  it('asks when to pick it up again when a card is dropped On hold, and sends nothing when cancelled', async () => {
    const calls = stubFetch(moved)
    const wrapper = await mountLake()

    await drag(wrapper, seed.path, '.idea-on-hold')
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('Move Seed round to On hold')
    await dialog.get('button.cancel').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(stagePosts(calls)).toEqual([])

    await drag(wrapper, seed.path, '.idea-on-hold')
    await wrapper.get('[role="dialog"] input[name="resumeIf"]').setValue('esce GPT-6')
    expect(wrapper.get('[role="dialog"] label').text()).toContain('Pick it up again if')
    await wrapper.get('[role="dialog"] form').trigger('submit')
    await flushPromises()

    expect(stagePosts(calls)).toEqual([{ path: seed.path, version: 'c1', stage: 'In attesa di novità', answers: { resumeIf: 'esce GPT-6' } }])
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('says the note changed outside Studio when a move is refused, and loads the board anew', async () => {
    stubFetch(() => new Response(JSON.stringify({ code: 'changed-outside-studio', error: 'The note changed outside Studio since it was read: reload it before saving.' }), { status: 409 }))
    const wrapper = await mountLake()

    await drag(wrapper, seed.path, '.idea-column[data-stage="Pubblicato"]')

    expect(wrapper.get('.idea-lake > [role="alert"]').text()).toBe('Seed round changed outside Studio, so its stage was not changed. The board has been reloaded.')
    wrapper.unmount()
  })

  it('changes the stage with the keyboard from the details panel, asking the reason to discard, and brings a discarded idea back', async () => {
    const calls = stubFetch(moved)
    const wrapper = await mountLake()

    await card(wrapper, seed.path).get('button.idea-open').trigger('click')
    await flushPromises()
    const panel = () => wrapper.get('aside.idea-details')
    expect((panel().get('select[name="stage"]').element as HTMLSelectElement).value).toBe('Idea')
    await panel().get('select[name="stage"]').setValue('Scartata')
    expect(panel().get('.stage-change .stage-question').text()).toContain('Why discard it')
    await panel().get('input[name="reason"]').setValue('già fatto da altri')
    await panel().get('form.stage-change').trigger('submit')
    await flushPromises()

    expect(stagePosts(calls)).toEqual([{ path: seed.path, version: 'v1', stage: 'Scartata', answers: { reason: 'già fatto da altri' } }])
    expect(panel().get('[role="status"]').text()).toBe('Moved to Discarded.')
    expect(panel().get('.where').text()).toBe('Modelli · Discarded')

    await panel().get('button[aria-label="Close details"]').trigger('click')
    await wrapper.get('input[name="discarded"]').setValue(true)
    await card(wrapper, old.path).get('button.idea-open').trigger('click')
    await flushPromises()
    await panel().get('select[name="stage"]').setValue('Idea')
    expect(panel().find('.stage-change .stage-question').exists()).toBe(false)
    await panel().get('form.stage-change').trigger('submit')
    await flushPromises()

    expect(stagePosts(calls)[1]).toEqual({ path: old.path, version: 'v1', stage: 'Idea' })
    wrapper.unmount()
  })

  it('reloads the note in the panel when its stage change is refused because it changed outside Studio', async () => {
    const calls = stubFetch(() => new Response(JSON.stringify({ code: 'changed-outside-studio', error: 'changed' }), { status: 409 }))
    const wrapper = await mountLake()

    await card(wrapper, seed.path).get('button.idea-open').trigger('click')
    await flushPromises()
    await wrapper.get('aside.idea-details select[name="stage"]').setValue('Copione')
    await wrapper.get('aside.idea-details form.stage-change').trigger('submit')
    await flushPromises()

    expect(wrapper.get('aside.idea-details [role="alert"]').text()).toBe('This note changed outside Studio, so its stage was not changed. It has been reloaded: try again.')
    expect(calls.filter((call) => call.url.startsWith('/api/ideas/note?path='))).toHaveLength(2)
    wrapper.unmount()
  })
})
