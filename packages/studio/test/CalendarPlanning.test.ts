// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PlanControls from '../src/publishing/components/PlanControls.vue'
import { localOffers, offered, offeredCandidate, type Served } from './offered'

vi.mock('../src/publishing/components/api', () => ({ postJson: vi.fn(async (_path, body) => ({ ok: true, data: { id: calendarId('moved/post', 'reel'), date: body.date ?? '2026-12-20', readiness: body.readiness ?? 'approved' } })) }))
import { postJson } from '../src/publishing/components/api'

describe('planning controls', () => {
  it('moves a post by its current identity and selected date', async () => {
    const wrapper = mount(PlanControls, { props: { id: calendarId('folder', 'reel'), date: '2026-12-19', current: 'draft', offers: localOffers('draft', ['move']) } })
    await wrapper.get('input[type=date]').setValue('2026-12-20')
    expect(postJson).not.toHaveBeenCalled()
    await wrapper.get('form').trigger('submit')
    expect(postJson).toHaveBeenCalledWith('/api/plan', { post: calendarId('folder', 'reel'), from: '2026-12-19', current: 'draft', date: '2026-12-20' })
    expect(wrapper.emitted('changed')?.[0]?.[0]).toMatchObject({ id: calendarId('moved/post', 'reel'), date: '2026-12-20' })
  })
  it('offers no day before today', () => {
    const wrapper = mount(PlanControls, { props: { id: calendarId('folder', 'reel'), date: '2026-12-20', today: '2026-12-19', current: 'draft', offers: localOffers('draft', ['move']) } })
    expect(wrapper.get('input[type=date]').attributes('min')).toBe('2026-12-19')
  })

  it('takes a dated post off the calendar, back to the drafts', async () => {
    vi.mocked(postJson).mockClear().mockResolvedValueOnce({ ok: true, data: { id: 'post', readiness: 'draft' } })
    const wrapper = mount(PlanControls, { props: { id: calendarId('folder', 'reel'), date: '2026-12-19', current: 'approved', offers: localOffers('approved', ['unplan']) } })
    await wrapper.get('button.unplan').trigger('click')
    expect(postJson).toHaveBeenCalledWith('/api/plan', { post: calendarId('folder', 'reel'), from: '2026-12-19', current: 'approved', date: null })
    await new Promise((resolve) => setTimeout(resolve))
    expect(wrapper.emitted('changed')?.[0]?.[0]).toEqual({ id: 'post', readiness: 'draft', removed: true })
  })

  it('offers Remove from calendar only where the server allows it', () => {
    const wrapper = mount(PlanControls, { props: { id: calendarId('folder', 'reel'), date: '2026-12-19', current: 'draft', offers: localOffers('draft', ['move']) } })
    expect(wrapper.find('button.unplan').exists()).toBe(false)
  })

  it('shows only the changes the post offers', () => {
    const wrapper = mount(PlanControls, { props: { id: 'draft', current: 'draft' } })
    expect(wrapper.find('input').exists()).toBe(false)
    expect(wrapper.find('button').exists()).toBe(false)
  })
})

import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import { calendarId } from '../shared/postIdentity'

describe('calendar planning interactions', () => {
  it('moves an editable planned post to the dropped day with its current identity', async () => {
    vi.mocked(postJson).mockResolvedValueOnce({ ok: true, data: { id: calendarId('out/new', 'reel'), date: '2026-12-21', readiness: 'approved' } })
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', planning: true, posts: offered([{ id: calendarId('out/old', 'reel'), cf: 'out/old', name: 'Planned post', kind: 'reel', date: '2026-12-20', state: 'planned', readiness: 'draft' }], { local: { [calendarId('out/old', 'reel')]: ['move'] } }) } })
    const chip = wrapper.get('.chip')
    const transfer = { setData: vi.fn(), getData: vi.fn((type: string) => type === 'application/x-studio-post' ? calendarId('out/old', 'reel') : ''), effectAllowed: '', dropEffect: '' }
    await chip.trigger('dragstart', { dataTransfer: transfer })
    await wrapper.get('[data-date="2026-12-21"]').trigger('drop', { dataTransfer: transfer })
    expect(postJson).toHaveBeenCalledWith('/api/plan', { post: calendarId('out/old', 'reel'), from: '2026-12-20', current: 'draft', date: '2026-12-21' })
  })
  it('refuses a drop on a day before today, without a request', async () => {
    vi.mocked(postJson).mockClear()
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', planning: true, posts: offered([{ id: calendarId('out/old', 'reel'), cf: 'out/old', name: 'Planned post', kind: 'reel', date: '2026-12-20', state: 'planned', readiness: 'draft' }], { local: { [calendarId('out/old', 'reel')]: ['move'] } }) } })
    const transfer = { setData: vi.fn(), getData: vi.fn((type: string) => type === 'application/x-studio-post' ? calendarId('out/old', 'reel') : ''), effectAllowed: '', dropEffect: '' }
    await wrapper.get('.chip').trigger('dragstart', { dataTransfer: transfer })
    await wrapper.get('[data-date="2026-12-18"]').trigger('drop', { dataTransfer: transfer })
    expect(postJson).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toContain('Choose today or a later day: a post cannot go on a day that has passed.')
  })

  it('closes the details of a post taken off the calendar and says it is back in the drafts', async () => {
    vi.mocked(postJson).mockClear().mockResolvedValueOnce({ ok: true, data: { id: 'old', readiness: 'draft' } })
    const post = { id: calendarId('out/2026-12-20-old', 'reel'), cf: 'out/2026-12-20-old', name: 'Planned post', kind: 'reel', date: '2026-12-20', state: 'planned', readiness: 'draft' } as const
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', planning: true, posts: offered([post], { local: { [post.id]: ['unplan'] } }) } })
    await wrapper.get('.chip').trigger('click')
    await wrapper.get('button.unplan').trigger('click')
    await new Promise((resolve) => setTimeout(resolve))
    await wrapper.setProps({ posts: [] })
    expect(wrapper.find('#post-details').exists()).toBe(false)
    expect(wrapper.text()).toContain('Back in the drafts, off the calendar')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('does not send a request for a foreign drag', async () => {
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', planning: true } })
    const transfer = { getData: vi.fn(() => 'foreign'), effectAllowed: '', dropEffect: '' }
    await wrapper.get('[data-date="2026-12-21"]').trigger('drop', { dataTransfer: transfer })
    expect(postJson).not.toHaveBeenCalled()
  })
})

describe('candidate plan interactions', () => {
  it('moves a drafts candidate using current draft and its candidate identity', async () => {
    vi.mocked(postJson).mockClear().mockResolvedValueOnce({ ok: true, data: { id: calendarId('candidate', 'reel'), date: '2026-12-22', readiness: 'draft' } })
    const candidate = offeredCandidate({ id: 'candidate', name: 'Candidate', origin: 'folder', state: 'drafts' })
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', planning: true, candidatePool: [candidate], candidates: [{ date: '2026-12-20', candidates: [candidate] }], signals: { postsPerDay: 1, emptyDays: [{ date: '2026-12-20', count: 0 }], reelQuota: 2, weeklyReels: [] } } })
    await wrapper.get('button.show-all').trigger('click')
    const transfer = { setData: vi.fn(), getData: vi.fn((type: string) => type === 'application/x-studio-candidate' ? 'candidate' : ''), effectAllowed: '', dropEffect: '' }
    await wrapper.get('[aria-label="All candidates"] li').trigger('dragstart', { dataTransfer: transfer })
    await wrapper.get('[data-date="2026-12-22"]').trigger('drop', { dataTransfer: transfer })
    expect(postJson).toHaveBeenCalledWith('/api/plan', { candidate: 'candidate', current: 'draft', date: '2026-12-22' })
  })
})

describe('dragging a candidate from its empty day', () => {
  const candidate = offeredCandidate({ id: 'candidate', name: 'Candidate', origin: 'folder', state: 'drafts' })
  const signals = { postsPerDay: 1, emptyDays: [{ date: '2026-12-20', count: 0 }], reelQuota: 2, weeklyReels: [] }
  const mountDay = (planning?: true) => mount(CalendarMonth, {
    props: { year: 2026, month: 12, today: '2026-12-19', planning, candidatePool: [candidate], candidates: [{ date: '2026-12-20', candidates: [candidate] }], signals },
  })

  it('drags a candidate of the shortlist straight onto a day, and says it can', async () => {
    vi.mocked(postJson).mockClear().mockResolvedValueOnce({ ok: true, data: { id: calendarId('candidate', 'reel'), date: '2026-12-20', readiness: 'draft' } })
    const wrapper = mountDay(true)
    const card = wrapper.get('[data-date="2026-12-20"] .candidates li')
    expect(card.attributes('draggable')).toBe('true')
    expect(wrapper.get('[data-date="2026-12-20"] .candidates .drag-hint').text()).toBe('Drag one onto a day to plan it')
    const transfer = { setData: vi.fn(), getData: vi.fn((type: string) => type === 'application/x-studio-candidate' ? 'candidate' : ''), effectAllowed: '', dropEffect: '' }
    await card.trigger('dragstart', { dataTransfer: transfer })
    expect(transfer.setData).toHaveBeenCalledWith('application/x-studio-candidate', 'candidate')
    await wrapper.get('[data-date="2026-12-20"]').trigger('drop', { dataTransfer: transfer })
    expect(postJson).toHaveBeenCalledWith('/api/plan', { candidate: 'candidate', current: 'draft', date: '2026-12-20' })
  })

  it('opens a candidate of a day with that day filled in, and names the day it was saved for', async () => {
    vi.mocked(postJson).mockClear().mockResolvedValueOnce({ ok: true, data: { id: calendarId('candidate', 'reel'), date: '2026-12-20', readiness: 'draft' } })
    const wrapper = mountDay(true)
    await wrapper.get('[data-date="2026-12-20"] .candidates li button').trigger('click')
    const input = wrapper.get<HTMLInputElement>('[aria-label="Candidate details"] input[type=date]')
    expect(input.element.value).toBe('2026-12-20')
    await wrapper.get('[aria-label="Candidate details"] form').trigger('submit')
    expect(postJson).toHaveBeenCalledWith('/api/plan', { candidate: 'candidate', current: 'draft', date: '2026-12-20' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(wrapper.get('.saved-notice').text()).toBe('Saved for Sun 20 Dec')
  })

  it('says so in the list of all candidates', async () => {
    const wrapper = mountDay(true)
    await wrapper.get('button.show-all').trigger('click')
    expect(wrapper.get('[aria-label="All candidates"] .drag-hint').text()).toBe('Drag a candidate onto a day to plan it.')
  })

  it('keeps the shortlist still without planning', () => {
    const wrapper = mountDay()
    expect(wrapper.get('[data-date="2026-12-20"] .candidates li').attributes('draggable')).toBe('false')
    expect(wrapper.find('.drag-hint').exists()).toBe(false)
  })
})

describe('editor selection after saving', () => {
  it('uses the newly returned folder on the next change, including across months', async () => {
    const post = {
      id: calendarId('out/old', 'reel'), cf: 'out/old', name: 'Orbit', kind: 'reel', date: '2026-12-20',
      state: 'planned', readiness: 'draft',
    } as const
    const next = { ...post, date: '2027-01-08', id: calendarId('out/january', 'reel'), cf: 'out/january' }
    const local: Served = { local: { [post.id]: ['move'], [next.id]: ['move'] } }
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', planning: true, posts: offered([post], local) } })
    await wrapper.get('.chip').trigger('click')
    vi.mocked(postJson).mockResolvedValueOnce({ ok: true, data: next })
    await wrapper.get('input[type=date]').setValue(next.date)
    await wrapper.get('.date-control').trigger('submit')
    expect(wrapper.emitted('navigate')?.[0]).toEqual([1])
    await wrapper.setProps({ year: 2027, month: 1, posts: offered([next], local) })
    expect(wrapper.get('#post-details code').text()).toBe('out/january')
    vi.mocked(postJson).mockResolvedValueOnce({ ok: true, data: { ...next, readiness: 'approved' } })
    await wrapper.get('.status-control button').trigger('click')
    expect(postJson).toHaveBeenLastCalledWith('/api/plan', { post: next.id, from: next.date, current: 'draft', readiness: 'approved' })
    await wrapper.setProps({ posts: offered([{ ...next, readiness: 'approved' }], local) })
    expect(wrapper.get('.status-control button').text()).toBe('Return to draft')
    vi.mocked(postJson).mockResolvedValueOnce({ ok: false, data: { error: 'Already queued' } })
    await wrapper.get('.status-control button').trigger('click')
    expect(wrapper.get('[role=alert]').text()).toBe('Already queued')
    expect(wrapper.emitted('changed')).toHaveLength(2)
  })

  it('opens the draggable pool directly from the calendar toolbar', async () => {
    const candidate = offeredCandidate({ id: 'seed', name: 'Seed', origin: 'folder', state: 'drafts' })
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', planning: true, candidatePool: [candidate] } })
    await wrapper.get('.toolbar .open-pool').trigger('click')
    expect(wrapper.get('[aria-label="All candidates"] li').attributes('draggable')).toBe('true')
  })
})
