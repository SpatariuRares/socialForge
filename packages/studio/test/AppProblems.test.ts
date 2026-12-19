// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'

const problem = (path: string) => ({ source: 'dated-folders', path, message: 'folder not found' })

async function mountWith(problems: ReturnType<typeof problem>[]) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts: [], problems }))))
  const wrapper = mount(App)
  await flushPromises()
  return wrapper
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('App problems notice', () => {
  it('stays dismissed after a reload', async () => {
    const first = await mountWith([problem('missing')])
    await first.get('[aria-label="Problems"] button[aria-label="Dismiss problems"]').trigger('click')
    first.unmount()

    const reloaded = await mountWith([problem('missing')])

    expect(reloaded.find('[aria-label="Problems"]').exists()).toBe(false)
  })

  it('shows again when the problems change after it was dismissed', async () => {
    const first = await mountWith([problem('missing')])
    await first.get('[aria-label="Problems"] button[aria-label="Dismiss problems"]').trigger('click')
    first.unmount()

    const reloaded = await mountWith([problem('missing'), problem('other')])

    expect(reloaded.find('[aria-label="Problems"]').exists()).toBe(true)
  })

  it('lists the first 3 problems and the rest on "Show all"', async () => {
    const wrapper = await mountWith(['a', 'b', 'c', 'd', 'e'].map(problem))

    const notice = wrapper.get('[aria-label="Problems"]')
    expect(notice.findAll('li').map((item) => item.get('code').text())).toEqual(['a', 'b', 'c'])
    const more = notice.get('button.show-all')
    expect(more.text()).toBe('Show all 5')
    await more.trigger('click')
    expect(notice.findAll('li').map((item) => item.get('code').text())).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(notice.find('button.show-all').exists()).toBe(false)
  })

  it('has no "Show all" with 3 problems or fewer', async () => {
    const wrapper = await mountWith(['a', 'b', 'c'].map(problem))

    expect(wrapper.get('[aria-label="Problems"]').findAll('li')).toHaveLength(3)
    expect(wrapper.find('button.show-all').exists()).toBe(false)
  })
})
