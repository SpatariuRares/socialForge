// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import { calendarId } from '../shared/postIdentity'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('App', () => {
  it('shows the current month and loads the calendar from the server', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ posts: [] })))
    vi.stubGlobal('fetch', fetchMock)

    const wrapper = mount(App)
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/calendar')
    expect(wrapper.get('h1').text()).toBe('December 2026')
    expect(wrapper.get('[aria-current="date"]').attributes('data-date')).toBe('2026-12-19')
    expect(wrapper.text()).toContain('No posts in this month.')
  })

  it('shows the signals the server sends', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
    const signals = { postsPerDay: 1, emptyDays: [{ date: '2026-12-20', count: 0 }], reelQuota: 2, weeklyReels: [] }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts: [], signals }))))

    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.get('[data-date="2026-12-20"]').classes()).toContain('empty-day')
    expect(wrapper.get('.week-reels').attributes('aria-label')).toBe('Reels this week: 0 / 2')
  })

  it('says so when the calendar cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))

    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe('Could not load the calendar.')
  })

  it('marks the posts of a same-theme pair on the calendar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
    const post = (cf: string, name: string, date: string) => ({ id: calendarId(cf, 'reel'), cf, name, kind: 'reel', date, state: 'published' })
    const calendar = {
      posts: [
        post('published/seed', 'Seed round', '2026-12-01'),
        post('published/runway', 'Runway', '2026-12-03'),
        post('published/other', 'Other', '2026-12-02'),
      ],
      signals: {
        postsPerDay: 1,
        emptyDays: [],
        reelQuota: 2,
        weeklyReels: [],
        sameTheme: [{ theme: 'Glossary', posts: [calendarId('published/seed', 'reel'), calendarId('published/runway', 'reel')], days: 2 }],
      },
    }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(calendar))))

    const wrapper = mount(App)
    await flushPromises()

    const seed = wrapper.get('[data-date="2026-12-01"] li')
    expect(seed.classes()).toContain('same-theme')
    expect(seed.get('.theme-mark').text()).toBe('Glossary')
    await seed.get('button.chip').trigger('click')
    expect(wrapper.get('[aria-label="Post details"] .signal').text()).toBe('Same theme "Glossary" as Runway, 2 days apart')
    await wrapper.get('[data-date="2026-12-03"] button.chip').trigger('click')
    expect(wrapper.get('[aria-label="Post details"] .signal').text()).toBe('Same theme "Glossary" as Seed round, 2 days apart')
    const other = wrapper.get('[data-date="2026-12-02"] li')
    expect(other.classes()).not.toContain('same-theme')
    expect(other.find('.theme-mark').exists()).toBe(false)
    await other.get('button.chip').trigger('click')
    expect(wrapper.find('[aria-label="Post details"] .signal').exists()).toBe(false)
  })

  it('hides the problems once dismissed', async () => {
    const problems = [{ source: 'dated-folders', path: 'missing', message: 'folder not found' }]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts: [], problems }))))

    const wrapper = mount(App)
    await flushPromises()
    await wrapper.get('[aria-label="Problems"] button[aria-label="Dismiss problems"]').trigger('click')

    expect(wrapper.find('[aria-label="Problems"]').exists()).toBe(false)
  })

  it('shows the problems the sources report', async () => {
    const problems = [
      { source: 'dated-folders', path: 'scheduled/2026-13-40-x', message: '2026-13-40 is not a valid date' },
      { source: 'dated-folders', path: 'missing', message: 'folder not found' },
    ]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts: [], problems }))))

    const wrapper = mount(App)
    await flushPromises()

    const list = wrapper.get('[aria-label="Problems"]')
    expect(list.findAll('li').map((item) => item.text())).toEqual([
      'scheduled/2026-13-40-x: 2026-13-40 is not a valid date (dated-folders)',
      'missing: folder not found (dated-folders)',
    ])
  })

  it('shows no problem list when the sources report none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts: [], problems: [] }))))

    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.find('[aria-label="Problems"]').exists()).toBe(false)
  })
})
