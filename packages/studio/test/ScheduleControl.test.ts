// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PostDetails from '../src/publishing/components/PostDetails.vue'
import type { CalendarPost } from '../shared/calendar'
import { offeredPost } from './offered'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

const approved: CalendarPost = {
  id: calendarId('approved/2027-03-05-harbour-lights', 'reel'),
  cf: 'approved/2027-03-05-harbour-lights',
  name: 'Harbour lights',
  kind: 'reel',
  date: '2027-03-05',
  state: 'planned',
  dateSource: 'folder',
  readiness: 'approved',
}
const queued: CalendarPost = { ...approved, id: queueCalendarId('2027-03-05-harbour-lights-reel'), state: 'queued', dateSource: 'queue', time: '12:30', queueItem: '2027-03-05-harbour-lights-reel' }

type Reply = { status?: number; body: unknown }
/** A fetch that answers each path with its reply and records the requests. */
function stubFetch(replies: Record<string, Reply>) {
  const requests: { path: string; body?: unknown }[] = []
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]
    // The panel's preview reads the post's media on its own: not a request of these controls.
    if (path !== '/api/post-media') requests.push({ path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })
    const reply = replies[path] ?? { status: 404, body: {} }
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 })
  })
  vi.stubGlobal('fetch', fetch)
  return requests
}

const mountDetails = (post: CalendarPost, scheduling: { times: string[] } | null = { times: ['12:30'] }) =>
  mount(PostDetails, { props: { post: offeredPost(post, { scheduling: scheduling ?? undefined, today: '2027-03-01' }), scheduling: scheduling ?? undefined, today: '2027-03-01' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the schedule control of the post details', () => {
  it('is shown with Publish disabled when scheduling is off, and not for a post that is not approved', async () => {
    stubFetch({})
    expect(mountDetails(approved, null).get('button.confirm').attributes('disabled')).toBeDefined()
    expect(mountDetails({ ...approved, readiness: 'draft' }).find('#schedule-title').exists()).toBe(false)
  })

  it('suggests free slots, shows the problems of the chosen slot and blocks confirming', async () => {
    const requests = stubFetch({
      '/api/schedule/slots': { body: { slots: ['2027-03-05T12:30:00Z'] } },
      '/api/schedule/check': { body: { problems: ['The slot is taken by item q-1.'], warnings: ['In the quiet hours (22:00 to 07:00).'] } },
    })
    const wrapper = mountDetails(approved)
    await flushPromises()

    await wrapper.get('button.slot').trigger('click')
    await flushPromises()

    expect(wrapper.get('button.slot').text()).toBe('Fri 5 Mar 2027, 12:30')
    expect(requests.at(-1)).toEqual({ path: '/api/schedule/check', body: { post: approved.id, day: '2027-03-05', time: '12:30' } })
    expect(wrapper.get('[aria-label="Problems"]').text()).toBe('The slot is taken by item q-1.')
    expect(wrapper.get('[aria-label="Warnings"]').text()).toBe('In the quiet hours (22:00 to 07:00).')
    expect(wrapper.get('button.confirm').attributes('disabled')).toBeDefined()
  })

  it('schedules the post at the chosen slot once the checks pass, with their warnings shown first', async () => {
    const requests = stubFetch({
      '/api/schedule/slots': { body: { slots: [] } },
      '/api/schedule/check': { body: { problems: [], warnings: ['Within 2 hours of item q-2 (2027-03-05T11:00:00Z).'] } },
      '/api/schedule': { body: { status: 'scheduled', problems: [], warnings: [] } },
    })
    const wrapper = mountDetails(approved)
    await wrapper.get('input[type="time"]').setValue('12:30')
    await flushPromises()
    expect(wrapper.get('[aria-label="Warnings"]').text()).toContain('Within 2 hours')

    await wrapper.get('button.confirm').trigger('click')
    await flushPromises()

    expect(requests.at(-1)).toEqual({ path: '/api/schedule', body: { post: approved.id, day: '2027-03-05', time: '12:30' } })
    expect(wrapper.get('[role="status"]').text()).toBe('Queued for Fri 5 Mar 2027, 12:30.')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('unschedules a queued item that has not gone out', async () => {
    const requests = stubFetch({ '/api/unschedule': { body: { status: 'unscheduled' } } })
    const wrapper = mountDetails(queued)

    await wrapper.get('button.unschedule').trigger('click')
    await flushPromises()

    expect(requests).toEqual([{ path: '/api/unschedule', body: { item: '2027-03-05-harbour-lights-reel' } }])
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('offers no unschedule for a published item', () => {
    stubFetch({})
    const wrapper = mountDetails({ ...queued, state: 'published', published: { media: '1' } })
    expect(wrapper.find('button.unschedule').exists()).toBe(false)
  })
})
