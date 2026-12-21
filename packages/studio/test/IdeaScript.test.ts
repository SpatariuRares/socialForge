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

const seed: IdeaCard = { path: 'Modelli/Bozza - Seed round.md', title: 'Seed round', section: 'Modelli', stage: 'Bozza', version: 'v1' }
const lake: IdeaLakeData & { configured: true } = { configured: true, stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })), sections: ['Modelli'], ideas: [seed], problems: [] }
const details = (version: string, stage = seed.stage): IdeaDetails => ({ ...seed, stage, format: '', source: '', priority: '', hook: '', body: '', version })

/** A fetch that answers the board, the note, and each stage change with `move`. */
function stubFetch(move: () => Response) {
  const posts: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ideas') return new Response(JSON.stringify(lake))
      if (url.startsWith('/api/ideas/note?path=')) return new Response(JSON.stringify(details('v1')))
      if (url === '/api/ideas/stage' && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return move()
      }
      return new Response('{}', { status: 404 })
    }),
  )
  return posts
}

async function mountLake() {
  window.history.replaceState(null, '', '/ideas')
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  await flushPromises()
  return wrapper
}

async function dropOnScript(wrapper: VueWrapper) {
  const data: Record<string, string> = {}
  const transfer = { setData: vi.fn((type: string, value: string) => (data[type] = value)), getData: vi.fn((type: string) => data[type] ?? ''), effectAllowed: '', dropEffect: '' }
  const target = wrapper.get('.idea-column[data-stage="Copione"]')
  await wrapper.get(`.idea-card[data-path="${seed.path}"]`).trigger('dragstart', { dataTransfer: transfer })
  await target.trigger('dragover', { dataTransfer: transfer })
  await target.trigger('drop', { dataTransfer: transfer })
  await flushPromises()
}

describe('moving an idea to Script', () => {
  it('asks the format, Reel or Carousel, in the dialog, and sends the one chosen as the vault writes it', async () => {
    const posts = stubFetch(() => new Response(JSON.stringify(details('v2', 'Copione'))))
    const wrapper = await mountLake()

    await dropOnScript(wrapper)
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('Move Seed round to Script')
    const group = dialog.get('fieldset.stage-question')
    expect(group.get('legend').text()).toBe('Format')
    const choices = group.findAll('label')
    expect(choices.map((choice) => choice.text())).toEqual(['Reel', 'Carousel'])
    expect(group.findAll('input[type="radio"][name="format"]').map((input) => (input.element as HTMLInputElement).value)).toEqual(['Reel', 'Carosello'])
    expect((group.get('input[type="radio"]').element as HTMLInputElement).required).toBe(true)

    await group.get('input[value="Carosello"]').setValue(true)
    await dialog.get('form').trigger('submit')
    await flushPromises()

    expect(posts).toEqual([{ path: seed.path, version: 'v1', stage: 'Copione', answers: { format: 'Carosello' } }])
    expect(wrapper.get('.idea-lake [role="status"]').text()).toBe('Seed round moved to Script.')
    wrapper.unmount()
  })

  it('asks the format in the details panel too', async () => {
    const posts = stubFetch(() => new Response(JSON.stringify(details('v2', 'Copione'))))
    const wrapper = await mountLake()

    await wrapper.get(`.idea-card[data-path="${seed.path}"] button.idea-open`).trigger('click')
    await flushPromises()
    const panel = wrapper.get('aside.idea-details')
    await panel.get('select[name="stage"]').setValue('Copione')
    await panel.get('.stage-change input[value="Reel"]').setValue(true)
    await panel.get('form.stage-change').trigger('submit')
    await flushPromises()

    expect(posts).toEqual([{ path: seed.path, version: 'v1', stage: 'Copione', answers: { format: 'Reel' } }])
    wrapper.unmount()
  })

  it('says what is missing when the template or the folder is not there', async () => {
    const error = "No Reel template: set it in this profile's Settings. Nothing was changed."
    stubFetch(() => new Response(JSON.stringify({ code: 'missing-template', error }), { status: 400 }))
    const wrapper = await mountLake()

    await dropOnScript(wrapper)
    await wrapper.get('[role="dialog"] input[value="Reel"]').setValue(true)
    await wrapper.get('[role="dialog"] form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('.idea-lake > [role="alert"]').text()).toBe(`Seed round cannot be moved: ${error}`)
    wrapper.unmount()
  })
})
