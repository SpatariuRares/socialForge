// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '../src/App.vue'
import WeekSummary from '../src/components/WeekSummary.vue'
import type { CalendarPost, CalendarSignals } from '../shared/calendar'

const post = (date: string, state: CalendarPost['state'], kind: CalendarPost['kind'] = 'carousel'): CalendarPost => ({
  id: `p/${date}-${state}-${kind}#${kind}`,
  cf: `p/${date}-${state}-${kind}`,
  name: 'A post',
  kind,
  date,
  state,
})

const signals: CalendarSignals = {
  postsPerDay: 1,
  emptyDays: [],
  reelQuota: 2,
  weeklyReels: [
    { week: '2026-12-07', reels: 4 },
    { week: '2026-12-14', reels: 1 },
  ],
}

// Today is Saturday 19 Dec 2026: its week runs from Monday 14 to Sunday 20 Dec.
const posts = [
  post('2026-12-10', 'published'),
  post('2026-12-14', 'published', 'reel'),
  post('2026-12-16', 'published'),
  post('2026-12-19', 'queued'),
  post('2026-12-20', 'planned'),
  post('2026-12-26', 'planned'),
]

const items = (wrapper: VueWrapper) =>
  Object.fromEntries(wrapper.findAll('dt').map((dt, index) => [dt.text(), wrapper.findAll('dd')[index].text()]))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('week summary', () => {
  it('counts the posts of the current week done and planned against the target, the reels against the quota, and how far the plan goes', () => {
    const wrapper = mount(WeekSummary, { props: { posts, signals, today: '2026-12-19' } })

    expect(wrapper.attributes('aria-label')).toBe('This week')
    expect(items(wrapper)).toEqual({ Done: '2', Planned: '2', Target: '7', Reels: '1/2', 'Planned until': 'Sat 26 Dec' })
  })

  it('says when nothing is planned from today on, and leaves out target and reels without signals', () => {
    const wrapper = mount(WeekSummary, { props: { posts: [post('2026-12-14', 'published')], today: '2026-12-19' } })

    expect(items(wrapper)).toEqual({ Done: '1', Planned: '0', 'Planned until': 'nothing planned' })
  })

  it('shows in the header of the app', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 19, 10, 0))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ posts, signals }))))

    const wrapper = mount(App)
    await flushPromises()

    expect(wrapper.get('header [aria-label="This week"]').text()).toContain('Planned until')
  })
})
