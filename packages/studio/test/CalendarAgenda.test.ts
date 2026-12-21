// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import type { CalendarPost, CalendarSignals } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

afterEach(() => vi.unstubAllGlobals())

function narrowScreen(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
}

const posts: CalendarPost[] = [
  { id: calendarId('published/a', 'reel'), cf: 'published/a', name: 'Seed round', kind: 'reel', date: '2026-12-02', state: 'published' },
  { id: calendarId('published/b', 'image'), cf: 'published/b', name: 'Next month', kind: 'image', date: '2027-01-02', state: 'published' },
]
const signals: CalendarSignals = { postsPerDay: 1, emptyDays: [{ date: '2026-12-20', count: 0 }], reelQuota: 2, weeklyReels: [{ week: '2026-11-30', reels: 1 }] }

describe('CalendarMonth on a narrow screen', () => {
  it('lists the days with a post, an empty-day flag or today as an agenda', () => {
    narrowScreen(true)
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts, signals } })

    expect(wrapper.find('[role="grid"]').exists()).toBe(false)
    expect(wrapper.findAll('.agenda-day').map((day) => day.attributes('data-date'))).toEqual(['2026-12-02', '2026-12-19', '2026-12-20'])
    expect(wrapper.get('[data-date="2026-12-02"] .name').text()).toBe('Seed round')
    expect(wrapper.get('[data-date="2026-12-20"] .empty-note').text()).toBe('No post')
    expect(wrapper.get('.agenda-week .week-reels').attributes('aria-label')).toBe('Reels this week: 1 / 2')
    expect(wrapper.text()).not.toContain('Next month')
  })

  it('shows the month grid on a wide screen', () => {
    narrowScreen(false)
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts, signals } })

    expect(wrapper.find('[role="grid"]').exists()).toBe(true)
    expect(wrapper.find('.agenda').exists()).toBe(false)
  })
})
