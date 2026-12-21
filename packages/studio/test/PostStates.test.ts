// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import NeedsAttention from '../src/publishing/components/NeedsAttention.vue'
import { nextStep, postState, POST_STATES, POST_STATE_MEANINGS, POST_STATE_NAMES } from '../shared/postStates'
import type { CalendarPost } from '../shared/calendar'
import { offered, type Local } from './offered'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

const base: CalendarPost = {
  id: calendarId('next/2026-12-21-foggy', 'carousel'), cf: 'next/2026-12-21-foggy', name: 'foggy', kind: 'carousel',
  date: '2026-12-21', state: 'planned', dateSource: 'folder',
}
const draft: CalendarPost = { ...base, readiness: 'draft' }
const draftSoon: CalendarPost = { ...draft, draftSoon: true }
const ready: CalendarPost = { ...base, readiness: 'approved' }
const queued: CalendarPost = {
  ...base, id: queueCalendarId('2026-12-21-foggy-post'), state: 'queued', dateSource: 'queue', time: '18:30', queueItem: '2026-12-21-foggy-post',
}
const failed: CalendarPost = { ...queued, lastRound: { status: 'failed', error: '400: unsupported media', at: '2026-12-20T09:00:00.000Z' } }
const published: CalendarPost = {
  ...base, id: queueCalendarId('2026-12-21-foggy-post'), state: 'published', dateSource: 'queue', time: '18:30',
  published: { media: '17', permalink: 'https://www.instagram.com/p/X/' },
}
const elsewhere = { ...published, publishedElsewhere: true as const }
const unrendered: CalendarPost = { ...ready, unrendered: true }

afterEach(() => {
  document.body.innerHTML = ''
})

describe('a post with nothing rendered', () => {
  it('is never Ready nor publishable, approved or not', () => {
    expect(postState(unrendered)).toBe('draft')
    expect(postState({ ...draft, unrendered: true })).toBe('draft')
    expect(nextStep(unrendered)).toEqual({ text: 'Not rendered: render it in ReelForge.' })
    expect(nextStep(unrendered, { queue: false })).toEqual({ text: 'Not rendered: render it in ReelForge.' })
  })
})

describe('the state vocabulary', () => {
  it('names one sequence of states, the same everywhere', () => {
    expect(POST_STATES.map((state) => POST_STATE_NAMES[state])).toEqual([
      'Draft', 'Ready', 'Queued', 'Published', 'Published elsewhere', 'Failed',
    ])
  })

  it('gives each post its state', () => {
    expect([draft, ready, queued, failed, published, elsewhere].map(postState)).toEqual([
      'draft', 'ready', 'queued', 'failed', 'published', 'published-elsewhere',
    ])
    expect(postState({ ...base, readiness: 'published' })).toBe('published')
    expect(postState({ ...published, offPlan: true })).toBe('published-elsewhere')
    expect(postState(base)).toBe('draft')
  })

  it('says the next step of each state in words', () => {
    expect(nextStep(draft)).toEqual({ text: 'Approve it when the content is done.' })
    expect(nextStep(draftSoon)).toEqual({ text: 'Approve by Mon 21 Dec: it is planned for that day.' })
    expect(nextStep(ready)).toEqual({ text: 'Publish it to put it in the queue: until then nothing goes out.' })
    expect(nextStep(queued)).toEqual({ text: 'Goes out Mon 21 Dec at 18:30. Until then it can be moved or unscheduled.' })
    expect(nextStep(failed)).toEqual({ text: 'The publisher could not post it. The next round tries again; move or unschedule it to change that.' })
    expect(nextStep(published)).toEqual({ text: 'Out on Instagram.' })
    expect(nextStep(elsewhere)).toEqual({ text: 'Published outside Studio, by hand or in Business Suite.' })
  })
})

const mountMonth = (posts: CalendarPost[], extra: { scheduling?: { times: string[] }; recording?: true; [prop: string]: unknown } = {}, local?: Record<string, Local[]>) =>
  mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: offered(posts, { ...extra, local }), ...extra }, attachTo: document.body })

describe('states on the calendar', () => {
  it('labels each chip with its state', () => {
    const wrapper = mountMonth([draft, { ...ready, date: '2026-12-22' }, { ...queued, date: '2026-12-23' }, { ...failed, date: '2026-12-24' }, { ...published, date: '2026-12-25' }, { ...elsewhere, date: '2026-12-26' }])
    const labels = ['21', '22', '23', '24', '25', '26'].map((day) => wrapper.get(`[data-date="2026-12-${day}"] .state-label`).text())
    expect(labels).toEqual(['Draft', 'Ready', 'Queued', 'Failed', 'Published', 'Published elsewhere'])
  })

  it('turns draft soon into the next step on the chip', () => {
    const chip = mountMonth([draftSoon]).get('[data-date="2026-12-21"] .post')
    expect(chip.get('.draft-soon').text()).toBe('Approve by Mon 21 Dec')
  })

  it('explains each state in one line in the legend', () => {
    const rows = mountMonth([]).findAll('[aria-label="States"] li').map((li) => li.text())
    expect(rows).toEqual(POST_STATES.map((state) => `${POST_STATE_NAMES[state]}${POST_STATE_MEANINGS[state]}`))
    expect(POST_STATE_MEANINGS.ready).toBe('Approved, on its day, not in the queue yet.')
  })

  it('shows the queued time, and the default slot of a planned post', () => {
    const wrapper = mountMonth([ready, { ...queued, date: '2026-12-22' }], { scheduling: { times: ['12:30', '18:30'] } })
    expect(wrapper.get('[data-date="2026-12-22"] .time').text()).toBe('18:30')
    const slot = wrapper.get('[data-date="2026-12-21"] .time')
    expect(slot.text()).toBe('12:30')
    expect(slot.classes()).toContain('default-slot')
  })

  it('names the state and its next step in the details', async () => {
    const wrapper = mountMonth([ready], { scheduling: { times: ['12:30'] } })
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    const panel = wrapper.get('[aria-label="Post details"]')
    const fields = Object.fromEntries(panel.findAll('dt').map((dt, index) => [dt.text(), panel.findAll('dd')[index].text()]))
    expect(fields).toMatchObject({ State: 'Ready', Date: 'Mon 21 Dec 2026, 12:30 (default slot)' })
    expect(fields).not.toHaveProperty('Content')
    const step = panel.get('[aria-label="Next step"]')
    expect(step.get('.next-text').text()).toBe('Publish it to put it in the queue: until then nothing goes out.')
    expect(step.get('button.confirm').text()).toBe('Publish on Mon 21 Dec 2026, 12:30')
  })

  it('offers no Publish on a post with nothing rendered, even with the queue connected', async () => {
    const wrapper = mountMonth([unrendered], { scheduling: { times: ['12:30'] } })
    expect(wrapper.get('[data-date="2026-12-21"] button.chip').text()).toContain('Draft')
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    const panel = wrapper.get('[aria-label="Post details"]')
    expect(panel.get('[aria-label="Next step"] .next-text').text()).toBe('Not rendered: render it in ReelForge.')
    expect(panel.find('button.confirm').exists()).toBe(false)
  })

  it('offers no Mark as published on a post with nothing rendered, and names what Return to draft does', async () => {
    const wrapper = mountMonth([unrendered], { planning: true, recording: true }, { [unrendered.id]: ['status'] })
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    const panel = wrapper.get('[aria-label="Post details"]')
    expect(panel.text()).not.toContain('Mark as published')
    expect(panel.text()).not.toContain('Record in the project')
    expect(panel.get('.status-control button').text()).toBe('Move content back to drafts')
    expect(panel.get('.status-control span').text()).toBe('Approved, but nothing is rendered yet')
  })

  it('offers Return to draft on a ready post of the calendar, at the top of its details', async () => {
    const wrapper = mountMonth([ready], { planning: true }, { [ready.id]: ['status'] })
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    const step = wrapper.get('[aria-label="Post details"] [aria-label="Next step"]')
    expect(step.get('.status-control button').text()).toBe('Return to draft')
  })

  it('offers Move and Unschedule on a queued post', async () => {
    const wrapper = mountMonth([queued], { scheduling: { times: ['12:30'] } })
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    const step = wrapper.get('[aria-label="Post details"] [aria-label="Next step"]')
    expect(step.get('.next-text').text()).toBe('Goes out Mon 21 Dec at 18:30. Until then it can be moved or unscheduled.')
    expect(step.find('button.move').exists()).toBe(true)
    expect(step.get('button.unschedule').text()).toBe('Unschedule')
  })
})

describe('states in Needs attention', () => {
  it('names failed items with the state name and asks to approve a draft by its day', () => {
    const wrapper = mount(NeedsAttention, {
      props: {
        posts: [failed, draftSoon],
        items: [
          { kind: 'publish-failed', post: failed.id, date: failed.date, message: 'failed in the round of 2026-12-20T09:00:00.000Z: 400' },
          { kind: 'draft-soon', post: draftSoon.id, date: draftSoon.date, message: 'scheduled 2026-12-21 and still a draft' },
        ],
      },
    })
    expect(wrapper.findAll('li').map((li) => li.text())).toEqual([
      'Failed foggy: failed in the round of 2026-12-20T09:00:00.000Z: 400',
      'Approve by Mon 21 Dec foggy: still a draft.',
    ])
  })
})
