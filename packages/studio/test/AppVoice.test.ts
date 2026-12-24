// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
  localStorage.clear()
})

it('discards the previous voice, script and pending take on a profile switch', async () => {
  const profiles = [{ id: 'a', label: '@first' }, { id: 'b', label: '@second' }]
  const voice = { audio: 'YQ==', seconds: 5, transcript: 'First reference', revision: 'r1' }
  let finish!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  let speaking: RequestInit | undefined
  vi.stubGlobal('fetch', vi.fn(async (path: string, options: RequestInit) => {
    if (path === '/api/profiles') return Response.json({ profiles })
    if (path === '/api/p/a/voice') return Response.json({ channel: 'one', voice })
    if (path === '/api/p/b/voice') return Response.json({ channel: 'two', voice: null })
    if (path === '/api/p/a/voice/speak') { speaking = options; return pending }
    return Response.json({}, { status: 404 })
  }))
  window.history.replaceState(null, '', '/voice')
  const wrapper = mount(App)
  try {
    await flushPromises()
    expect(wrapper.text()).toContain('First reference')
    await wrapper.get('#voice-script').setValue('Ciao')
    await wrapper.get('button.primary').trigger('click')
    expect(JSON.parse(String(speaking?.body))).toEqual({ channel: 'one', revision: 'r1', text: 'Ciao', variation: false })
    await wrapper.get('select[aria-label="Profile"]').setValue('b')
    await flushPromises()
    expect(speaking?.signal?.aborted).toBe(true)
    finish(new Response('late'))
    await flushPromises()
    expect(wrapper.get('main').text()).toContain('@second')
    expect(wrapper.text()).not.toContain('First reference')
    expect(wrapper.find('audio').exists()).toBe(false)
    expect(wrapper.find('#voice-script').exists()).toBe(false)
    await wrapper.get('select[aria-label="Profile"]').setValue('a')
    await flushPromises()
    expect(wrapper.get<HTMLTextAreaElement>('#voice-script').element.value).toBe('')
  } finally { wrapper.unmount() }
})
