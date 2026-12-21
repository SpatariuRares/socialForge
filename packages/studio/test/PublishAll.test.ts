// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PublishAll from '../src/publishing/components/PublishAll.vue'
import type { CalendarPost } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'
import { offered } from './offered'

const post = (folder: string, date: string, extra: Partial<CalendarPost> = {}): CalendarPost => ({
  id: calendarId(`scheduled/${folder}`, 'carousel'), cf: `scheduled/${folder}`, name: folder, kind: 'carousel',
  date, state: 'planned', readiness: 'approved', dateSource: 'folder', ...extra,
})

/** As the server serves them with a queue on 2026-12-21: each with its offers. */
const posts: CalendarPost[] = offered([
  post('2026-12-20-past', '2026-12-20'),
  post('2026-12-21-first', '2026-12-21'),
  post('2026-12-21-second', '2026-12-21'),
  post('2026-12-22-draft', '2026-12-22', { readiness: 'draft' }),
  post('2026-12-23-bare', '2026-12-23', { unrendered: true }),
  post('2026-12-24-big', '2026-12-24', { overSlideLimit: true }),
  post('2026-12-25-full', '2026-12-25'),
  { ...post('2026-12-26-queued', '2026-12-26'), state: 'queued', queueItem: '2026-12-26-queued-carousel' },
], { scheduling: { times: ['12:30', '18:30'] }, today: '2026-12-21' })

/** The plan the scheduler answers for the batch preview. */
const entries = [
  { post: calendarId('scheduled/2026-12-21-first', 'carousel'), name: '2026-12-21-first', at: '2026-12-21T12:30:00+01:00', problems: [], warnings: [] },
  { post: calendarId('scheduled/2026-12-21-second', 'carousel'), name: '2026-12-21-second', at: '2026-12-21T18:30:00+01:00', problems: [], warnings: [] },
  { post: calendarId('scheduled/2026-12-25-full', 'carousel'), name: '2026-12-25-full', problems: ['No free slot on its day: open the post to pick one.'], warnings: [] },
]

function stubFetch(refuse?: string[]) {
  const calls: { path: string; body?: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const parsed = new URL(url, 'http://studio.test')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ path: parsed.pathname, body })
    if (parsed.pathname === '/api/schedule/batch/preview') return new Response(JSON.stringify({ entries, revision: 'r1' }))
    if (refuse) return new Response(JSON.stringify({ status: 'refused', problems: refuse, warnings: [] }), { status: 422 })
    return new Response(JSON.stringify({ status: 'scheduled', items: [], entries }))
  }))
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('Publish all', () => {
  it('counts only the ready posts from today on that the queue can take', () => {
    stubFetch()
    const wrapper = mount(PublishAll, { props: { posts, today: '2026-12-21' } })
    expect(wrapper.get('button.publish-all').text()).toBe('Publish all ready posts (3)…')
  })

  it('shows the slot the scheduler planned for each post before anything is queued, then queues them as one batch', async () => {
    const calls = stubFetch()
    const wrapper = mount(PublishAll, { props: { posts, today: '2026-12-21' } })
    await wrapper.get('button.publish-all').trigger('click')
    await flushPromises()

    expect(calls.map((call) => call.body)).toEqual([
      { posts: [calendarId('scheduled/2026-12-21-first', 'carousel'), calendarId('scheduled/2026-12-21-second', 'carousel'), calendarId('scheduled/2026-12-25-full', 'carousel')] },
    ])
    const rows = wrapper.findAll('[aria-label="Posts to queue"] li').map((row) => row.text())
    expect(rows).toEqual([
      '2026-12-21-first Mon 21 Dec, 12:30',
      '2026-12-21-second Mon 21 Dec, 18:30',
      '2026-12-25-full No free slot on its day: open the post to pick one.',
    ])
    expect(calls.filter((call) => call.path === '/api/schedule/batch')).toEqual([])

    await wrapper.get('button.confirm-all').trigger('click')
    await flushPromises()

    expect(calls.filter((call) => call.path === '/api/schedule/batch').map((call) => call.body)).toEqual([
      {
        posts: [
          { post: calendarId('scheduled/2026-12-21-first', 'carousel'), at: '2026-12-21T12:30:00+01:00' },
          { post: calendarId('scheduled/2026-12-21-second', 'carousel'), at: '2026-12-21T18:30:00+01:00' },
        ],
        revision: 'r1',
      },
    ])
    expect(wrapper.get('[role="status"]').text()).toBe('Queued 2 posts.')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('says nothing was queued when the scheduler refused the batch, and why', async () => {
    stubFetch(['2026-12-21-first: The caption is empty.'])
    const wrapper = mount(PublishAll, { props: { posts, today: '2026-12-21' } })
    await wrapper.get('button.publish-all').trigger('click')
    await flushPromises()
    await wrapper.get('button.confirm-all').trigger('click')
    await flushPromises()

    expect(wrapper.get('[role="status"]').text()).toBe('Nothing was queued.')
    expect(wrapper.get('[aria-label="Not queued"]').text()).toBe('2026-12-21-first: The caption is empty.')
  })

  it('cancels without queueing anything', async () => {
    const calls = stubFetch()
    const wrapper = mount(PublishAll, { props: { posts, today: '2026-12-21' } })
    await wrapper.get('button.publish-all').trigger('click')
    await flushPromises()
    await wrapper.get('button.cancel-all').trigger('click')
    expect(wrapper.find('[aria-label="Posts to queue"]').exists()).toBe(false)
    expect(calls.filter((call) => call.path === '/api/schedule/batch')).toEqual([])
  })
})
