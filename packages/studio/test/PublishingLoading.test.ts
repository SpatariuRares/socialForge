// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PublishingView from '../src/publishing/PublishingView.vue'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the calendar while it loads', () => {
  it('says it is loading instead of showing an empty plan, then shows the plan', async () => {
    let answer: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (String(url).includes('/calendar')) return new Promise<Response>((resolve) => { answer = resolve })
      return Promise.resolve(new Response('{}'))
    }))
    const wrapper = mount(PublishingView)
    await flushPromises()

    expect(wrapper.get('[role="status"].loading').text()).toBe('Loading the calendar…')
    expect(wrapper.text()).not.toContain('No posts in this month')
    expect(wrapper.text()).not.toContain('Scheduling off')
    expect(wrapper.find('.summary').exists()).toBe(false)

    answer(new Response(JSON.stringify({ posts: [], scheduling: { times: ['12:30'] } })))
    await flushPromises()
    expect(wrapper.find('.loading').exists()).toBe(false)
    expect(wrapper.find('.summary').exists()).toBe(true)
    expect(wrapper.text()).toContain('Scheduling on')
  })
})
