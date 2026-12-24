// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

async function mountAt(path: string) {
  window.history.replaceState(null, '', path)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ posts: [] })))
  vi.stubGlobal('fetch', fetchMock)
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  return { wrapper, fetchMock }
}

const navLinks = (wrapper: Awaited<ReturnType<typeof mountAt>>['wrapper']) =>
  wrapper.findAll('nav[aria-label="Areas"] a').map((link) => ({
    text: link.text(),
    href: link.attributes('href'),
    current: link.attributes('aria-current'),
  }))

describe('App shell', () => {
  it('shows every area in the navigation, the Idea Lake before Publishing, Publishing open by default', async () => {
    const { wrapper, fetchMock } = await mountAt('/')

    expect(navLinks(wrapper)).toEqual([
      { text: 'Idea Lake', href: '/ideas', current: undefined },
      { text: 'Publishing', href: '/publishing', current: 'page' },
      { text: 'Analytics', href: '/analytics', current: undefined },
      { text: 'Voice', href: '/voice', current: undefined },
      { text: 'Community Next', href: '/community', current: undefined },
      { text: 'Research Next', href: '/research', current: undefined },
      { text: 'Distribution Next', href: '/distribution', current: undefined },
    ])
    expect(wrapper.get('h1').text()).toBe('December 2026')
    expect(fetchMock).toHaveBeenCalledWith('/api/calendar')
    wrapper.unmount()
  })

  it('closes the mobile area menu after navigating and lets Escape return to its trigger', async () => {
    const { wrapper } = await mountAt('/')
    const toggle = wrapper.get('button[aria-controls="area-links"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const analytics = wrapper.get('nav a[href="/analytics"]')
    await analytics.trigger('keydown', { key: 'Escape' })
    expect(document.activeElement).toBe(toggle.element)
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    await analytics.trigger('click', { button: 0 })
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(wrapper.get('h1').text()).toBe('Analytics')
    wrapper.unmount()
  })

  it('opens Publishing at its own route', async () => {
    const { wrapper } = await mountAt('/publishing')

    expect(wrapper.get('h1').text()).toBe('December 2026')
    expect(wrapper.get('nav[aria-label="Areas"] a[aria-current="page"]').text()).toBe('Publishing')
    wrapper.unmount()
  })

  it.each([
    ['/community', 'Community', [18, 19]],
    ['/research', 'Research', [20, 21]],
    ['/distribution', 'Distribution', [14, 22]],
  ])('opens %s as an area coming next that links its issues and loads no data', async (path, label, issues) => {
    const { wrapper, fetchMock } = await mountAt(path)

    expect(wrapper.get('h1').text()).toBe(label)
    expect(wrapper.get('nav[aria-label="Areas"] a[aria-current="page"]').text()).toContain(label)
    expect(wrapper.text()).toContain('Coming next')
    const links = wrapper.findAll('.area-issues a').map((link) => link.attributes('href'))
    expect(links).toEqual(issues.map((number) => `https://github.com/SpatariuRares/socialForge/issues/${number}`))
    expect(fetchMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('moves to another area from the navigation without reloading the page', async () => {
    const { wrapper } = await mountAt('/')

    await wrapper.get('nav[aria-label="Areas"] a[href="/research"]').trigger('click')

    expect(window.location.pathname).toBe('/research')
    expect(wrapper.get('h1').text()).toBe('Research')
    wrapper.unmount()
  })

  it('follows the browser back button between areas', async () => {
    const { wrapper } = await mountAt('/community')
    window.history.pushState(null, '', '/publishing')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('December 2026')
    wrapper.unmount()
  })
})
