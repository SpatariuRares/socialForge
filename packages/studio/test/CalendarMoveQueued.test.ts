// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import ScheduleControl from '../src/publishing/components/ScheduleControl.vue'
import type { CalendarPost } from '../shared/calendar'
import { offered, offeredPost } from './offered'

const queued: CalendarPost = {
  id: 'queue#2026-12-21-harbour-lights-reel',
  cf: 'approved/2026-12-21-harbour-lights',
  name: 'Harbour lights',
  kind: 'reel',
  date: '2026-12-21',
  time: '18:30',
  state: 'queued',
  dateSource: 'queue',
  readiness: 'approved',
  queueItem: '2026-12-21-harbour-lights-reel',
}
/** An `at` on this day and time, in whatever offset the machine running the test has. */
const atOn = (day: string, time: string) => new RegExp(`^${day}T${time}:00(Z|[+-]\\d{2}:\\d{2})$`)

function stubFetch(status: number, body: unknown) {
  const requests: { path: string; body: Record<string, unknown> }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ path: url.split('?')[0], body: init?.body ? JSON.parse(String(init.body)) : {} })
      return new Response(JSON.stringify(body), { status })
    }),
  )
  return requests
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const mountMonth = (posts: CalendarPost[]) =>
  mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: offered(posts, { scheduling: { times: ['12:30', '18:30'] } }), scheduling: { times: ['12:30', '18:30'] } } })

async function dragTo(wrapper: ReturnType<typeof mountMonth>, id: string, date: string) {
  const transfer = { setData: vi.fn(), getData: vi.fn((type: string) => (type === 'application/x-studio-post' ? id : '')), effectAllowed: '', dropEffect: '' }
  await wrapper.get('.chip').trigger('dragstart', { dataTransfer: transfer })
  await wrapper.get(`[data-date="${date}"]`).trigger('drop', { dataTransfer: transfer })
  await flushPromises()
}

describe('dragging a queued post on the calendar', () => {
  it('moves its queue item to the dropped day at the same time, and reloads the calendar', async () => {
    const requests = stubFetch(200, { status: 'moved', item: { id: queued.queueItem }, problems: [], warnings: [] })
    const wrapper = mountMonth([queued])

    expect(wrapper.get('li.post').attributes('draggable')).toBe('true')
    await dragTo(wrapper, queued.id, '2026-12-23')

    expect(requests).toHaveLength(1)
    expect(requests[0].path).toBe('/api/schedule/move')
    expect(requests[0].body.item).toBe(queued.queueItem)
    expect(requests[0].body.at).toMatch(atOn('2026-12-23', '18:30'))
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('shows why the move was refused and leaves the post where it was', async () => {
    const reason = `Item ${queued.queueItem} is being processed by the publisher (containers.json lists its container): it stays where it is.`
    stubFetch(422, { status: 'refused', problems: [reason], warnings: [] })
    const wrapper = mountMonth([queued])

    await dragTo(wrapper, queued.id, '2026-12-23')

    expect(wrapper.get('[role=alert]').text()).toBe(reason)
    expect(wrapper.emitted('changed')).toBeUndefined()
    expect(wrapper.get('[data-date="2026-12-21"]').text()).toContain('Harbour lights')
  })

  it('does not let a published post, or a queued one without scheduling, be dragged', () => {
    stubFetch(200, {})
    const published = mountMonth([{ ...queued, state: 'published' }])
    const readOnly = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: offered([queued]) } })

    expect(published.get('li.post').attributes('draggable')).not.toBe('true')
    expect(readOnly.get('li.post').attributes('draggable')).not.toBe('true')
  })
})

describe('moving a queued post from its details', () => {
  it('moves it to the day and time chosen', async () => {
    const requests = stubFetch(200, { status: 'moved', item: { id: queued.queueItem }, problems: [], warnings: [] })
    const wrapper = mount(ScheduleControl, { props: { post: offeredPost(queued, { scheduling: { times: ['12:30'] } }), today: '2026-12-19' } })

    await wrapper.get('input[type=date]').setValue('2026-12-24')
    await wrapper.get('input[type=time]').setValue('12:30')
    await wrapper.get('button.move').trigger('click')
    await flushPromises()

    expect(requests.map((request) => request.path)).toEqual(['/api/schedule/move'])
    expect(requests[0].body.at).toMatch(atOn('2026-12-24', '12:30'))
    expect(wrapper.get('[role=status]').text()).toBe('Moved to Thu 24 Dec 2026, 12:30.')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })
})
