// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import type { CalendarPost } from '../shared/calendar'
import type { PostMedia } from '../shared/postMedia'
import { calendarId, datedFolderName, queueCalendarId } from '../shared/postIdentity'

vi.mock('../src/publishing/components/api', () => ({ postJson: vi.fn() }))
import { postJson } from '../src/publishing/components/api'
import { offered, type Local } from './offered'

const cf = (date: string) => 'scheduled-reels/' + datedFolderName(date, 'harbour')
const planned: CalendarPost = {
  id: calendarId(cf('2027-03-05'), 'reel'), cf: cf('2027-03-05'), name: 'Harbour lights', kind: 'reel', date: '2027-03-05',
  state: 'planned', dateSource: 'folder', readiness: 'approved',
}
const moved: CalendarPost = { ...planned, id: calendarId(cf('2027-03-09'), 'reel'), cf: cf('2027-03-09'), date: '2027-03-09' }
const media: PostMedia = { formats: [{ format: 'reel', video: { file: 'reel.mp4', url: '/api/media?file=reel.mp4', kind: 'video' }, coverMs: 1200 }] }

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = url.split('?')[0]
    if (path === '/api/post-media') return new Response(JSON.stringify(media))
    if (path === '/api/schedule/slots') return new Response(JSON.stringify({ slots: [] }))
    if (path === '/api/schedule/check') return new Response(JSON.stringify({ problems: [], warnings: [] }))
    return new Response('{}', { status: 404 })
  }))
})
afterEach(() => vi.unstubAllGlobals())

/** The posts as the server serves them: the planned ones local to planning, each with its offers. */
const serve = (posts: CalendarPost[]) => offered(posts, {
  scheduling: { times: ['12:30'] }, today: '2027-03-01',
  local: Object.fromEntries(posts.filter((post) => !post.queueItem).map((post) => [post.id, ['move'] as Local[]])),
})
const mountCalendar = (posts: CalendarPost[]) =>
  mount(CalendarMonth, { props: { year: 2027, month: 3, today: '2027-03-01', planning: true, scheduling: { times: ['12:30'] }, posts: serve(posts) } })

async function prepareCoverFrame(wrapper: ReturnType<typeof mountCalendar>) {
  await wrapper.get('.chip').trigger('click')
  await flushPromises()
  await wrapper.get('input.cover-frame').setValue('2500')
  await flushPromises()
}

describe('the publishing options prepared for a post on the calendar', () => {
  it('are still there after the post moves to another day', async () => {
    const wrapper = mountCalendar([planned])
    await prepareCoverFrame(wrapper)

    vi.mocked(postJson).mockResolvedValueOnce({ ok: true, data: { id: moved.id, date: moved.date, readiness: 'approved' } })
    await wrapper.get('input[type=date]').setValue(moved.date)
    await wrapper.get('.date-control').trigger('submit')
    await flushPromises()
    await wrapper.setProps({ posts: serve([moved]) })
    await flushPromises()

    expect(wrapper.get('#post-details code').text()).toBe(moved.cf)
    expect((wrapper.get('input.cover-frame').element as HTMLInputElement).value).toBe('2500')
  })

  it('are still there after the post was a queue item and came back on another day', async () => {
    const wrapper = mountCalendar([planned])
    await prepareCoverFrame(wrapper)

    // Queued from elsewhere, then unscheduled and moved: the open post follows the queue item and back.
    const itemId = '2027-03-09-harbour-reel'
    const queued: CalendarPost = {
      ...moved, id: queueCalendarId(itemId), state: 'queued', dateSource: 'queue', queueItem: itemId, time: '12:30',
      alsoIn: [{ dateSource: 'folder', cf: moved.cf }],
    }
    await wrapper.setProps({ posts: serve([{ ...queued, alsoIn: [{ dateSource: 'folder', cf: planned.cf }], cf: planned.cf }]) })
    await flushPromises()
    expect(wrapper.find('input.cover-frame').exists()).toBe(false)
    await wrapper.setProps({ posts: serve([queued]) })
    await wrapper.setProps({ posts: serve([moved]) })
    await flushPromises()

    expect(wrapper.get('#post-details code').text()).toBe(moved.cf)
    expect((wrapper.get('input.cover-frame').element as HTMLInputElement).value).toBe('2500')
  })
})
