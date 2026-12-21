// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'

const attention = [
  { kind: 'idea-unreadable', path: 'Modelli/Idea - Broken.md', message: 'Studio cannot read this idea note: unknown stage "Boh"' },
  {
    kind: 'idea-stage',
    path: 'Spazio/Idea - Orbit.md',
    message: 'the idea is Published, but its post "Orbit" is Ready: Studio leaves the stage as it is, change it in the Idea Lake if it is wrong',
  },
]

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('Needs attention lists the Idea Lake problems', () => {
  it('shows an idea whose stage disagrees with its post and an unreadable idea note, each with its note and what is wrong', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts: [], attention }))))
    const wrapper = mount(App)
    await flushPromises()

    const list = wrapper.get('[aria-label="Needs attention"]')
    expect(list.get('h2').text()).toBe('Needs attention (2)')
    expect(list.findAll('li').map((item) => item.text())).toEqual([
      'Unreadable idea Modelli/Idea - Broken.md: Studio cannot read this idea note: unknown stage "Boh"',
      'Idea stage Spazio/Idea - Orbit.md: the idea is Published, but its post "Orbit" is Ready: Studio leaves the stage as it is, change it in the Idea Lake if it is wrong',
    ])
  })
})
