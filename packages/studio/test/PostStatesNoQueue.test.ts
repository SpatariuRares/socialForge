// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import CaptionPreview from '../src/publishing/components/CaptionPreview.vue'
import ScheduleControl from '../src/publishing/components/ScheduleControl.vue'
import { activeProfile } from '../src/shell/profile'
import { nextStep } from '../shared/postStates'
import type { CalendarPost } from '../shared/calendar'
import type { PostMedia } from '../shared/postMedia'
import { offered, offeredPost } from './offered'
import { calendarId } from '../shared/postIdentity'

const ready: CalendarPost = {
  id: calendarId('planned/2026-12-23-seed', 'carousel'), cf: 'planned/2026-12-23-seed', name: 'Seed', kind: 'carousel',
  date: '2026-12-23', state: 'planned', dateSource: 'folder', readiness: 'approved',
}
const long: CalendarPost = { ...ready, id: calendarId('planned/2026-12-26-long', 'carousel'), cf: 'planned/2026-12-26-long', name: 'Long', date: '2026-12-26', slides: 12, overSlideLimit: true }
const media: PostMedia = {
  formats: [{ format: 'carousel', slides: [1, 2].map((number) => ({ number, media: { file: `post-${number}.jpg`, url: `/m/${number}`, kind: 'image' as const } })) }],
  caption: { text: 'Money first.', characters: 12, hashtags: 0, maxCharacters: 2200, maxHashtags: 30 },
}

beforeEach(() => {
  localStorage.clear()
  activeProfile.id = 'spati'
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes('post-media') ? media : {}))))
})
afterEach(() => {
  document.body.innerHTML = ''
  activeProfile.id = undefined
  vi.unstubAllGlobals()
})

describe('the next step without a queue or over 10 slides', () => {
  it('asks to connect the queue in Settings when none is connected', () => {
    expect(nextStep(ready, { queue: false })).toEqual({
      text: 'Connect the queue in Settings to publish it: until then nothing goes out.',
    })
  })

  it('asks to publish a carousel over 10 slides by hand, with or without a queue', () => {
    const byHand = { text: 'Publish it by hand: the Instagram API takes at most 10 slides. Export it, post it, then mark it as published.' }
    expect(nextStep(long, { queue: true })).toEqual(byHand)
    expect(nextStep(long, { queue: false })).toEqual(byHand)
  })
})

const mountMonth = (posts: CalendarPost[], extra: { scheduling?: { times: string[] }; recording?: true; [prop: string]: unknown } = {}) =>
  mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: offered(posts, extra), ...extra }, attachTo: document.body })

describe('the details of a ready post with no queue connected', () => {
  it('shows the slot choice and the options, with Publish disabled and the way to connect the queue', async () => {
    const wrapper = mountMonth([ready])
    await wrapper.get('button.chip').trigger('click')
    await flushPromises()
    const step = wrapper.get('[aria-label="Next step"]')
    expect(step.get('.next-text').text()).toBe('Connect the queue in Settings to publish it: until then nothing goes out.')
    expect(step.find('input[type="date"]').exists()).toBe(true)
    expect(step.find('input[type="time"]').exists()).toBe(true)
    expect(step.find('.publishing-options').exists()).toBe(true)
    const publish = step.get('button.confirm')
    expect(publish.attributes('disabled')).toBeDefined()
    const reason = step.get('.publish-blocked')
    expect(reason.text()).toBe('Publish needs the queue: Connect the queue in Settings.')
    expect(reason.get('a').attributes('href')).toBe('/settings?edit=spati')
    expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/schedule'))).toEqual([])
  })

  it('says no time is set when no default slot is configured', async () => {
    const wrapper = mountMonth([ready])
    await wrapper.get('button.chip').trigger('click')
    const panel = wrapper.get('[aria-label="Post details"]')
    const fields = Object.fromEntries(panel.findAll('dt').map((dt, index) => [dt.text(), panel.findAll('dd')[index].text()]))
    expect(fields.Date).toBe('Wed 23 Dec 2026, no time set')
  })

  it('takes the default slot from the configured times even without a queue', async () => {
    const wrapper = mountMonth([ready], { slotTimes: ['12:30', '18:30'] })
    expect(wrapper.get('.post .time').text()).toBe('12:30')
    await wrapper.get('button.chip').trigger('click')
    const panel = wrapper.get('[aria-label="Post details"]')
    expect(panel.get('input[type="time"]').element).toHaveProperty('value', '12:30')
  })
})

describe('a carousel over 10 slides', () => {
  it('explains automatic detection after export when Studio reads Instagram', async () => {
    const wrapper = mountMonth([long], { recording: true, instagramSync: true })
    await wrapper.get('button.chip').trigger('click')
    await flushPromises()
    const step = wrapper.get('[aria-label="Next step"]')
    expect(step.get('.next-text').text()).toContain('Studio checks Instagram automatically')
    expect(step.get('.export').text()).not.toContain('mark it as published')
    expect(step.get('details.record-option').attributes('open')).toBeUndefined()
    expect(step.find('a.download').exists()).toBe(true)
    wrapper.unmount()
  })

  it('puts the export, then Mark as published right under it, inside the next step, and no Publish', async () => {
    const wrapper = mountMonth([long], { recording: true, scheduling: { times: ['12:30'] } })
    await wrapper.get('button.chip').trigger('click')
    await flushPromises()
    const step = wrapper.get('[aria-label="Next step"]')
    expect(step.get('.next-text').text()).toBe('Publish it by hand: the Instagram API takes at most 10 slides. Export it, post it, then mark it as published.')
    const blocks = step.findAll('.export, .record').map((block) => (block.classes().includes('export') ? 'export' : 'record'))
    expect(blocks).toEqual(['export', 'record'])
    expect(step.find('button.confirm').exists()).toBe(false)
    expect(wrapper.findAll('section.export')).toHaveLength(1)
  })
})

describe('publishing options prepared before the queue is connected', () => {
  it('keeps them for the profile and the post until the post is scheduled', async () => {
    const first = mount(ScheduleControl, { props: { post: offeredPost(ready), today: '2026-12-19', media, connected: false } })
    await first.get('.publishing-options input.collaborators').setValue('ada lin')
    first.unmount()

    const again = mount(ScheduleControl, { props: { post: offeredPost(ready), today: '2026-12-19', media, connected: false } })
    expect(again.get('.publishing-options input.collaborators').element).toHaveProperty('value', 'ada lin')
    again.unmount()

    activeProfile.id = 'auxio'
    const other = mount(ScheduleControl, { props: { post: offeredPost(ready), today: '2026-12-19', media, connected: false } })
    expect(other.get('.publishing-options input.collaborators').element).toHaveProperty('value', '')
    other.unmount()
    activeProfile.id = 'spati'

    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const path = String(url)
      if (path.includes('/schedule/check')) return new Response(JSON.stringify({ problems: [], warnings: [] }))
      if (path.includes('/schedule/slots')) return new Response(JSON.stringify({ slots: [] }))
      return new Response(JSON.stringify({ status: 'scheduled', problems: [], warnings: [] }))
    }))
    const connected = mount(ScheduleControl, { props: { post: offeredPost(ready, { scheduling: { times: ['12:30'] } }), today: '2026-12-19', media, connected: true, defaultTime: '12:30' } })
    await flushPromises()
    await connected.get('button.confirm').trigger('click')
    await flushPromises()
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)?.[1]?.body))
    expect(body.options).toEqual({ collaborators: ['ada', 'lin'] })
    expect(localStorage.length).toBe(0)
  })
})

describe('the caption counts', () => {
  it('shows 0 hashtags as 0', () => {
    const wrapper = mount(CaptionPreview, { props: { caption: media.caption } })
    expect(wrapper.get('.count.hashtags').text()).toBe('0 / 30 hashtags')
  })

  it('warns above 2,000 characters, before the limit', () => {
    const near = mount(CaptionPreview, { props: { caption: { ...media.caption!, text: 'x'.repeat(2050), characters: 2050 } } })
    expect(near.get('.caption-warning').text()).toBe('2,050 characters: close to the 2,200 limit.')
    const short = mount(CaptionPreview, { props: { caption: { ...media.caption!, text: 'x'.repeat(1999), characters: 1999 } } })
    expect(short.find('.caption-warning').exists()).toBe(false)
  })
})
