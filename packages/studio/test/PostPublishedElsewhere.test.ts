// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PostDetails from '../src/publishing/components/PostDetails.vue'
import type { CalendarPost } from '../shared/calendar'
import { activeProfile } from '../src/shell/profile'
import { offeredPost } from './offered'
import { calendarId } from '../shared/postIdentity'

const elsewhere: CalendarPost = {
  id: calendarId('drafts/2026-12-20-freehand-bitter-lesson', 'carousel'),
  cf: 'drafts/2026-12-20-freehand-bitter-lesson',
  name: 'Freehand bitter lesson',
  kind: 'carousel',
  date: '2026-12-20',
  state: 'published',
  readiness: 'draft',
  publishedElsewhere: true,
  published: { media: '2001', permalink: 'https://www.instagram.com/p/FREEHAND/' },
}
const planned: CalendarPost = {
  id: calendarId('approved/2026-12-21-harbour-lights', 'reel'),
  cf: 'approved/2026-12-21-harbour-lights',
  name: 'Harbour lights',
  kind: 'reel',
  date: '2026-12-21',
  state: 'planned',
  readiness: 'approved',
}
const changes = ['Write approved/2026-12-21-harbour-lights/publication.json', 'Move approved/2026-12-21-harbour-lights to published/2026-12-21-harbour-lights']
const publication = { url: 'https://www.instagram.com/reel/HARBOUR/', date: '2026-12-21', account: 'example.page', formats: ['reel'] }

function stubFetch(replies: Record<string, unknown>) {
  const requests: { path: string; body?: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!url.startsWith('/api/post-media')) requests.push({ path: url, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })
      const reply = replies[url]
      return new Response(JSON.stringify(reply ?? {}), { status: reply ? 200 : 404 })
    }),
  )
  return requests
}

const mountDetails = (post: CalendarPost, recording = true) =>
  mount(PostDetails, { props: { post: offeredPost(post, { today: '2026-12-20', ...(recording && { recording: true as const }) }), today: '2026-12-20', ...(recording && { recording: true as const }) } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a post published outside Studio', () => {
  it('says it is published elsewhere, links to it and offers to record it by its id', async () => {
    const requests = stubFetch({ '/api/publication/post/preview': { status: 'planned', publication, changes } })
    const wrapper = mountDetails(elsewhere)

    expect(wrapper.get('.elsewhere-note').text()).toContain('Published elsewhere')
    expect(wrapper.get('a.permalink').attributes('href')).toBe('https://www.instagram.com/p/FREEHAND/')
    expect(wrapper.find('button.mark-published').exists()).toBe(false)

    await wrapper.get('button.record').trigger('click')
    await flushPromises()

    expect(requests).toEqual([{ path: '/api/publication/post/preview', body: { post: elsewhere.id } }])
    expect(wrapper.get('[aria-label="Changes"]').text()).toContain(changes[0])
  })

  it("shows the time a post went out on Instagram in the record's summary", async () => {
    stubFetch({ '/api/publication/post/preview': { status: 'planned', publication: { ...publication, date: '2026-12-20' }, changes } })
    const wrapper = mountDetails({ ...elsewhere, time: '19:05' })

    await wrapper.get('button.record').trigger('click')
    await flushPromises()

    expect(wrapper.get('.record-summary').text()).toBe('Published on Sun 20 Dec 2026, 19:05 on @example.page · link')
  })

  it('marks a planned post as published with the pasted permalink, previewed before recording', async () => {
    const requests = stubFetch({
      '/api/publication/post/preview': { status: 'planned', publication, changes, verified: false },
      '/api/publication/post/record': { status: 'recorded', publication, changes, verified: false },
    })
    const wrapper = mountDetails(planned)

    await wrapper.get('input.permalink-input').setValue(' https://www.instagram.com/reel/HARBOUR/ ')
    await wrapper.get('input.went-out').setValue('2026-12-21T19:05')
    await wrapper.get('form.mark').trigger('submit')
    await flushPromises()

    expect(wrapper.get('.record-summary').text()).toBe('Published on Mon 21 Dec 2026, 19:05 on @example.page · link')
    expect(wrapper.get('.record-summary a').attributes('href')).toBe(publication.url)
    expect(wrapper.get('.unverified').text()).toContain('could not check')
    expect(wrapper.get('details.record-json summary').text()).toBe('Details')

    await wrapper.get('button.confirm-record').trigger('click')
    await flushPromises()

    const body = { post: planned.id, permalink: 'https://www.instagram.com/reel/HARBOUR/', at: '2026-12-21T19:05' }
    expect(requests).toEqual([
      { path: '/api/publication/post/preview', body },
      { path: '/api/publication/post/record', body },
    ])
    expect(wrapper.get('.record-done').text()).toBe('Recorded: publication.json written.')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('starts the date and time of the publication at now, in the profile time zone', () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T22:30:00Z'), toFake: ['Date'] })
    activeProfile.timeZone = 'Asia/Tokyo'
    try {
      stubFetch({})
      expect((mountDetails(planned).get('input.went-out').element as HTMLInputElement).value).toBe('2026-12-21T07:30')
    } finally {
      vi.useRealTimers()
      activeProfile.timeZone = undefined
    }
  })

  it('offers no mark for a published, queued or off-plan post, nor without recording', () => {
    stubFetch({})
    expect(mountDetails(planned, false).find('form.mark').exists()).toBe(false)
    expect(mountDetails({ ...planned, state: 'queued', queueItem: 'item-1' }).find('form.mark').exists()).toBe(false)
    expect(mountDetails({ ...planned, state: 'published', readiness: 'published' }).find('form.mark').exists()).toBe(false)
    expect(mountDetails({ ...planned, cf: 'instagram/9', offPlan: true, readiness: undefined }).find('form.mark').exists()).toBe(false)
  })
})
