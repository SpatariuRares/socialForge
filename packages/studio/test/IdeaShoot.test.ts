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

let seed: IdeaCard = { path: 'Modelli/Bozza - Seed round.md', title: 'Seed round', section: 'Modelli', stage: 'Copione', version: 'v1' }
const lake = (): IdeaLakeData & { configured: true } => ({ configured: true, stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })), sections: ['Modelli'], ideas: [seed], problems: [] })
const details = (version: string, stage = seed.stage): IdeaDetails => ({ ...seed, stage, format: '', source: '', priority: '', hook: '', body: '', version })

/** A fetch that answers the board, the note, and each stage change with `move`. */
function stubFetch(move: () => Response) {
  const posts: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ideas') return new Response(JSON.stringify(lake()))
      if (url.startsWith('/api/ideas/note?path=')) return new Response(JSON.stringify(details('v1', seed.stage)))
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

async function dropOn(wrapper: VueWrapper, stage: string) {
  const data: Record<string, string> = {}
  const transfer = { setData: vi.fn((type: string, value: string) => (data[type] = value)), getData: vi.fn((type: string) => data[type] ?? ''), effectAllowed: '', dropEffect: '' }
  const target = wrapper.get(`.idea-column[data-stage="${stage}"]`)
  await wrapper.get(`.idea-card[data-path="${seed.path}"]`).trigger('dragstart', { dataTransfer: transfer })
  await target.trigger('dragover', { dataTransfer: transfer })
  await target.trigger('drop', { dataTransfer: transfer })
  await flushPromises()
}

describe('moving an idea to To shoot', () => {
  it('asks the recording date in the dialog, a required date, and sends it as YYYY-MM-DD', async () => {
    seed = { ...seed, stage: 'Copione' }
    const posts = stubFetch(() => new Response(JSON.stringify(details('v2', 'Da girare'))))
    const wrapper = await mountLake()

    await dropOn(wrapper, 'Da girare')
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('Move Seed round to To shoot')
    const question = dialog.get('label.stage-question')
    expect(question.get('span').text()).toBe('Recording date')
    const input = question.get('input[name="recording"]')
    expect((input.element as HTMLInputElement).type).toBe('date')
    expect((input.element as HTMLInputElement).required).toBe(true)

    await input.setValue('2026-12-22')
    await dialog.get('form').trigger('submit')
    await flushPromises()

    expect(posts).toEqual([{ path: seed.path, version: 'v1', stage: 'Da girare', answers: { recording: '2026-12-22' } }])
    expect(wrapper.get('.idea-lake [role="status"]').text()).toBe('Seed round moved to To shoot.')
    wrapper.unmount()
  })

  it('says why when the script note is missing', async () => {
    seed = { ...seed, stage: 'Da girare' }
    const error = 'The script note "Spati/Reel/Copioni/Reel - Copione - Seed round" that copione links is not in the vault: restore it or fix copione. Nothing was changed.'
    stubFetch(() => new Response(JSON.stringify({ code: 'missing-script', error }), { status: 409 }))
    const wrapper = await mountLake()

    await dropOn(wrapper, 'Programmato')
    await flushPromises()

    expect(wrapper.get('.idea-lake > [role="alert"]').text()).toBe(`Seed round cannot be moved: ${error}`)
    wrapper.unmount()
  })
})

describe('moving an idea back to Script', () => {
  it('from a later stage asks nothing: the format was chosen already', async () => {
    seed = { ...seed, stage: 'Programmato' }
    const posts = stubFetch(() => new Response(JSON.stringify(details('v2', 'Copione'))))
    const wrapper = await mountLake()

    await dropOn(wrapper, 'Copione')
    await flushPromises()

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(posts).toEqual([{ path: seed.path, version: 'v1', stage: 'Copione' }])
    wrapper.unmount()
  })
})
