// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PostDetails from '../src/publishing/components/PostDetails.vue'
import QueueCleanup from '../src/publishing/components/QueueCleanup.vue'
import type { CalendarPost } from '../shared/calendar'
import { offeredPost } from './offered'
import { queueCalendarId } from '../shared/postIdentity'

const published: CalendarPost = {
  id: queueCalendarId('2027-03-05-harbour-lights-reel'),
  cf: 'approved/2027-03-05-harbour-lights',
  name: 'Harbour lights',
  kind: 'reel',
  date: '2027-03-05',
  time: '18:30',
  state: 'published',
  dateSource: 'queue',
  queueItem: '2027-03-05-harbour-lights-reel',
  published: { media: '1', permalink: 'https://www.instagram.com/reel/HARBOUR/' },
}
const publication = { url: 'https://www.instagram.com/reel/HARBOUR/', date: '2027-03-05', account: 'example.page', formats: ['reel'] }
const changes = [
  'Write approved/2027-03-05-harbour-lights/publication.json',
  'Move approved/2027-03-05-harbour-lights to published/2027-03-05-harbour-lights',
]

type Reply = { status?: number; body: unknown }
function stubFetch(replies: Record<string, Reply>) {
  const requests: { path: string; body?: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      // The panel's preview reads the post's media on its own: not a request of these controls.
      if (!url.startsWith('/api/post-media')) requests.push({ path: url, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })
      const reply = replies[url] ?? { status: 404, body: {} }
      return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 })
    }),
  )
  return requests
}

const mountDetails = (post: CalendarPost) =>
  mount(PostDetails, { props: { post: offeredPost(post, { scheduling: { times: [] }, today: '2027-03-06' }), scheduling: { times: [] }, today: '2027-03-06' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('recording a publication from the post details', () => {
  it('is offered only for a published queue item, with scheduling on', () => {
    stubFetch({})
    expect(mountDetails(published).find('button.record').exists()).toBe(true)
    expect(mountDetails({ ...published, state: 'queued', published: undefined }).find('button.record').exists()).toBe(false)
    expect(mount(PostDetails, { props: { post: offeredPost(published) } }).find('button.record').exists()).toBe(false)
  })

  it('shows what will change before changing any file, then records on confirm', async () => {
    const requests = stubFetch({
      '/api/publication/preview': { body: { status: 'planned', publication, changes } },
      '/api/publication/record': { body: { status: 'recorded', publication, changes } },
    })
    const wrapper = mountDetails(published)

    await wrapper.get('button.record').trigger('click')
    await flushPromises()

    expect(requests).toEqual([{ path: '/api/publication/preview', body: { item: published.queueItem } }])
    expect(wrapper.get('[aria-label="Changes"]').text()).toContain(changes[0])
    expect(wrapper.get('[aria-label="Changes"]').text()).toContain(changes[1])
    expect(wrapper.get('.publication').text()).toContain('"account": "example.page"')

    await wrapper.get('button.confirm-record').trigger('click')
    await flushPromises()

    expect(requests.at(-1)).toEqual({ path: '/api/publication/record', body: { item: published.queueItem } })
    expect(wrapper.get('.record-done').text()).toBe('Recorded: publication.json written.')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('says when the post is already recorded, and shows the problems of a refused record', async () => {
    stubFetch({ '/api/publication/preview': { body: { status: 'planned', publication, changes: [] } } })
    const recordedAlready = mountDetails(published)
    await recordedAlready.get('button.record').trigger('click')
    await flushPromises()
    expect(recordedAlready.get('.record-done').text()).toBe('Already recorded: nothing to change.')
    expect(recordedAlready.find('button.confirm-record').exists()).toBe(false)

    stubFetch({ '/api/publication/preview': { status: 422, body: { status: 'refused', problems: ['Set STUDIO_INSTAGRAM_ACCOUNT, the account publication.json records.'] } } })
    const refused = mountDetails(published)
    await refused.get('button.record').trigger('click')
    await flushPromises()
    expect(refused.get('[aria-label="Record problems"]').text()).toBe('Set STUDIO_INSTAGRAM_ACCOUNT, the account publication.json records.')
    expect(refused.find('button.confirm-record').exists()).toBe(false)
  })
})

describe('cleaning up the queue', () => {
  const items = [
    { id: '2027-03-05-harbour-lights-reel', name: 'Harbour lights', keys: ['a/harbour-lights-reel.mp4'], warnings: ['Not recorded in the project yet: once cleaned up it can only be recorded by hand.'] },
    { id: '2027-03-04-old-mill-reel', name: 'Old mill', keys: ['b/old-mill-reel.mp4'], warnings: [] },
  ]

  it('lists the items and files it would remove, with their warnings, then removes those items on confirm', async () => {
    const requests = stubFetch({
      '/api/cleanup/preview': { body: { items } },
      '/api/cleanup': { body: { status: 'cleaned', items } },
    })
    const wrapper = mount(QueueCleanup)

    await wrapper.get('button.cleanup').trigger('click')
    await flushPromises()

    const listed = wrapper.get('[aria-label="Items to clean up"]').text()
    expect(listed).toContain('Harbour lights')
    expect(listed).toContain('a/harbour-lights-reel.mp4')
    expect(listed).toContain('Not recorded in the project yet')
    expect(requests).toEqual([{ path: '/api/cleanup/preview', body: {} }])

    await wrapper.get('button.confirm-cleanup').trigger('click')
    await flushPromises()

    expect(requests.at(-1)).toEqual({ path: '/api/cleanup', body: { items: items.map((item) => item.id) } })
    expect(wrapper.get('[role="status"]').text()).toBe('Cleaned up 2 items.')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('says when there is nothing to clean up', async () => {
    stubFetch({ '/api/cleanup/preview': { body: { items: [] } } })
    const wrapper = mount(QueueCleanup)
    await wrapper.get('button.cleanup').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toBe('No published item to clean up.')
    expect(wrapper.find('button.confirm-cleanup').exists()).toBe(false)
  })
})
