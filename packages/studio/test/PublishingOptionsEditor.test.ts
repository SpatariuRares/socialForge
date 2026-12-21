// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PostDetails from '../src/publishing/components/PostDetails.vue'
import type { CalendarPost } from '../shared/calendar'
import type { PostMedia } from '../shared/postMedia'
import { offeredPost } from './offered'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

const carousel: CalendarPost = {
  id: calendarId('approved/2027-03-05-harbour-lights', 'carousel'),
  cf: 'approved/2027-03-05-harbour-lights',
  name: 'Harbour lights',
  kind: 'carousel',
  date: '2027-03-05',
  state: 'planned',
  dateSource: 'folder',
  readiness: 'approved',
}
const reel: CalendarPost = { ...carousel, id: calendarId('approved/2027-03-05-harbour-lights', 'reel'), kind: 'reel' }

const file = (name: string) => ({ file: name, url: `/api/media?file=${name}`, kind: name.endsWith('.mp4') ? ('video' as const) : ('image' as const) })
const carouselMedia: PostMedia = {
  formats: [{ format: 'carousel', slides: [{ number: 1, media: file('post-1.jpg') }, { number: 2, media: file('post-2.mp4') }, { number: 3, media: file('post-3.jpg') }] }],
}
const reelMedia: PostMedia = { formats: [{ format: 'reel', video: file('reel.mp4'), coverMs: 1200 }] }

/** A fetch that answers the post's media and the schedule calls, and records what is sent to /api/schedule. */
function stubFetch(media: PostMedia) {
  const scheduled: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.split('?')[0]
      if (path === '/api/post-media') return new Response(JSON.stringify(media))
      if (path === '/api/schedule/slots') return new Response(JSON.stringify({ slots: [] }))
      if (path === '/api/schedule/check') return new Response(JSON.stringify({ problems: [], warnings: [] }))
      if (path === '/api/schedule') {
        scheduled.push(JSON.parse(String(init?.body)))
        return new Response(JSON.stringify({ status: 'scheduled', problems: [], warnings: [] }))
      }
      return new Response('{}', { status: 404 })
    }),
  )
  return scheduled
}

async function mountDetails(post: CalendarPost) {
  const wrapper = mount(PostDetails, { props: { post: offeredPost(post, { scheduling: { times: ['12:30'] }, today: '2027-03-01' }), scheduling: { times: ['12:30'] }, today: '2027-03-01' } })
  await wrapper.get('input[type="time"]').setValue('12:30')
  await flushPromises()
  return wrapper
}

afterEach(() => vi.unstubAllGlobals())

describe('the publishing options of the post details', () => {
  it('ask an alt text for each image slide, none for a video slide, and send them with the schedule', async () => {
    const scheduled = stubFetch(carouselMedia)
    const wrapper = await mountDetails(carousel)

    const altTexts = wrapper.findAll('textarea.alt-text')
    expect(altTexts.map((field) => field.attributes('aria-label'))).toEqual(['Alt text of slide 1', 'Alt text of slide 3'])
    await altTexts[0]!.setValue('Harbour lights from the pier.')
    await wrapper.get('input.collaborators').setValue('@harbour.bakers, early.loaves')
    await wrapper.get('input.location').setValue('110123456789012')
    await wrapper.get('button.confirm').trigger('click')
    await flushPromises()

    expect(scheduled).toEqual([
      {
        post: carousel.id,
        day: '2027-03-05',
        time: '12:30',
        options: {
          alt_text: ['Harbour lights from the pier.', null, null],
          collaborators: ['@harbour.bakers', 'early.loaves'],
          location_id: '110123456789012',
        },
      },
    ])
  })

  it("offer a reel's cover frame, from ReelForge's cover moment, and share to feed, on by default", async () => {
    const scheduled = stubFetch(reelMedia)
    const wrapper = await mountDetails(reel)

    expect(wrapper.find('textarea.alt-text').exists()).toBe(false)
    expect((wrapper.get('input.cover-frame').element as HTMLInputElement).value).toBe('1200')
    expect((wrapper.get('input.share-to-feed').element as HTMLInputElement).checked).toBe(true)
    await wrapper.get('input.cover-frame').setValue('2500')
    await wrapper.get('input.share-to-feed').setValue(false)
    await wrapper.get('button.confirm').trigger('click')
    await flushPromises()

    expect(scheduled).toEqual([{ post: reel.id, day: expect.any(String), time: expect.any(String), options: { thumb_offset: 2500, share_to_feed: false } }])
  })

  it('send no options when none was set: the server applies the defaults', async () => {
    const scheduled = stubFetch(reelMedia)
    const wrapper = await mountDetails(reel)

    await wrapper.get('button.confirm').trigger('click')
    await flushPromises()

    expect(scheduled).toEqual([{ post: reel.id, day: expect.any(String), time: expect.any(String) }])
  })

  it('are shown on a queued post, read only', async () => {
    stubFetch(carouselMedia)
    const queued: CalendarPost = {
      ...carousel,
      id: queueCalendarId('2027-03-05-harbour-lights-carousel'),
      state: 'queued',
      dateSource: 'queue',
      time: '12:30',
      queueItem: '2027-03-05-harbour-lights-carousel',
      options: { alt_text: ['Harbour lights from the pier.', null, null], collaborators: ['harbour.bakers'], location_id: '110123456789012' },
    }
    const wrapper = mount(PostDetails, { props: { post: offeredPost(queued, { scheduling: { times: ['12:30'] }, today: '2027-03-01' }), scheduling: { times: ['12:30'] }, today: '2027-03-01' } })
    await flushPromises()

    const summary = wrapper.get('[aria-label="Publishing options"]')
    expect(summary.text()).toContain('Slide 1: Harbour lights from the pier.')
    expect(summary.text()).toContain('@harbour.bakers')
    expect(summary.text()).toContain('110123456789012')
    expect(wrapper.find('input.collaborators').exists()).toBe(false)
  })

  it('explain where a location id comes from, with a link to Facebook\'s help on finding a Page ID', async () => {
    stubFetch(carouselMedia)
    const wrapper = await mountDetails(carousel)

    const label = wrapper.get('input.location').element.closest('label')!
    expect(label.textContent).toContain('The number of the Facebook Page of the place (a shop, a venue, a city), for example 110123456789012. The Page must have an address.')
    const link = label.querySelector('a')!
    expect(link.getAttribute('href')).toBe('https://www.facebook.com/help/1503421039731588')
    expect(link.textContent).toBe('How to find a Page ID')
    expect(link.getAttribute('target')).toBe('_blank')
  })

  it('show collaborators as @usernames and say there are up to 3', async () => {
    stubFetch(carouselMedia)
    const wrapper = await mountDetails(carousel)

    const field = wrapper.get('input.collaborators')
    expect(field.attributes('placeholder')).toBe('@user1, @user2')
    expect(field.element.closest('label')!.textContent).toContain('Up to 3 Instagram usernames')
  })
})
