// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/components/CalendarMonth.vue'
import type { Candidate, CalendarSignals, DayCandidates } from '../shared/calendar'

const signals: CalendarSignals = {
  postsPerDay: 1,
  emptyDays: [
    { date: '2026-12-20', count: 0 },
    { date: '2026-12-21', count: 0 },
  ],
  reelQuota: 2,
  weeklyReels: [],
}

const briefed: Candidate = {
  id: 'rent-or-buy',
  name: 'Renting is not throwing money away',
  origin: 'brief',
  formats: ['reel', 'carousel'],
  briefStatus: 'ready',
  blockedBy: ['winter-outfit'],
}
const draft: Candidate = { id: 'example-undated', name: 'Example without a date', origin: 'folder', cf: 'drafts/example-undated', state: 'drafts' }

const mountWith = (candidates?: DayCandidates[]) =>
  mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', signals, candidates } })

describe('CalendarMonth candidates', () => {
  it('lists the candidates of each empty day', () => {
    const wrapper = mountWith([
      { date: '2026-12-20', candidates: [briefed, draft] },
      { date: '2026-12-21', candidates: [draft] },
    ])

    const items = wrapper.findAll('[data-date="2026-12-20"] .candidates li')
    expect(items.map((item) => item.get('.name').text())).toEqual(['Renting is not throwing money away', 'Example without a date'])
    expect(items[0].get('.meta').text()).toBe('brief · reel, carousel · blocked by winter-outfit')
    expect(items[1].get('.meta').text()).toBe('draft')
    expect(wrapper.findAll('[data-date="2026-12-21"] .candidates li')).toHaveLength(1)
    expect(wrapper.findAll('[data-date="2026-12-19"] .candidates')).toHaveLength(0)
  })

  it('says when an empty day has no candidate', () => {
    const wrapper = mountWith([{ date: '2026-12-20', candidates: [] }])

    expect(wrapper.get('[data-date="2026-12-20"] .no-candidates').text()).toBe('No undated draft')
  })
})
