// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PostPreview from '../src/publishing/components/PostPreview.vue'
import CaptionPreview from '../src/publishing/components/CaptionPreview.vue'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import type { CalendarPost } from '../shared/calendar'
import type { PostMedia } from '../shared/postMedia'
import { calendarId } from '../shared/postIdentity'

const slide = (number: number, kind: 'image' | 'video' = 'image') => ({
  number,
  media: { file: `post-${number}.${kind === 'image' ? 'jpg' : 'mp4'}`, url: `/api/media?cf=x&file=post-${number}`, kind },
})

const both: PostMedia = {
  formats: [
    { format: 'carousel', slides: [slide(1), slide(2, 'video'), { number: 3, problem: 'post-3 is missing.' }, slide(4)] },
    { format: 'reel', video: { file: 'reel.mp4', url: '/api/media?cf=x&file=reel.mp4', kind: 'video' }, coverMs: 1200 },
  ],
  caption: { text: 'Moss grows. #moss', characters: 17, hashtags: 1, maxCharacters: 2200, maxHashtags: 30 },
}

const mountPreview = (media: PostMedia = both) => mount(PostPreview, { props: { media, name: 'Moss walls' }, attachTo: document.body })
const counter = (wrapper: ReturnType<typeof mountPreview>) => wrapper.get('.counter').text()

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the carousel preview', () => {
  it('shows every slide in order with its number and count, a missing one as a problem', () => {
    const wrapper = mountPreview()

    const slides = wrapper.findAll('.slide')
    expect(slides.map((entry) => entry.attributes('aria-label'))).toEqual(['Slide 1 of 4', 'Slide 2 of 4', 'Slide 3 of 4', 'Slide 4 of 4'])
    expect(slides[0].get('img').attributes('src')).toBe('/api/media?cf=x&file=post-1')
    expect(slides[1].get('video').attributes('src')).toBe('/api/media?cf=x&file=post-2')
    expect(slides[2].find('img').exists()).toBe(false)
    expect(slides[2].get('.problem').text()).toContain('post-3 is missing.')
    expect(counter(wrapper)).toBe('1/4')
  })

  it('moves between slides with the arrows and the keyboard, and stops at the ends', async () => {
    const wrapper = mountPreview()
    const previous = wrapper.get('button[aria-label="Previous slide"]')
    expect(previous.attributes('disabled')).toBeDefined()

    await wrapper.get('button[aria-label="Next slide"]').trigger('click')
    expect(counter(wrapper)).toBe('2/4')
    await wrapper.get('.viewer').trigger('keydown', { key: 'ArrowRight' })
    await wrapper.get('.viewer').trigger('keydown', { key: 'ArrowRight' })
    await wrapper.get('.viewer').trigger('keydown', { key: 'ArrowRight' })
    expect(counter(wrapper)).toBe('4/4')
    expect(wrapper.get('button[aria-label="Next slide"]').attributes('disabled')).toBeDefined()
    await wrapper.get('.viewer').trigger('keydown', { key: 'ArrowLeft' })
    expect(counter(wrapper)).toBe('3/4')
  })

  it('shows a slide that fails to load as a problem, not a blank', async () => {
    const wrapper = mountPreview()
    await wrapper.findAll('.slide')[0].get('img').trigger('error')

    expect(wrapper.findAll('.slide')[0].get('.problem').text()).toContain('post-1.jpg did not load.')
  })
})

describe('a post with both formats', () => {
  it('shows both, and plays the reel inline from its cover', async () => {
    const wrapper = mountPreview()
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map((tab) => tab.text())).toEqual(['Carousel4 slides', 'Reel'])
    expect(tabs[0].attributes('aria-selected')).toBe('true')

    await tabs[1].trigger('click')
    const video = wrapper.get('.reel video')
    expect(video.attributes('src')).toBe('/api/media?cf=x&file=reel.mp4')
    expect(video.attributes('controls')).toBeDefined()
    expect(video.attributes('playsinline')).toBeDefined()
    expect(wrapper.get('.cover-note').text()).toBe('Cover: the frame at 1.2 s')
    expect(wrapper.find('.slide').exists()).toBe(false)
  })

  it('shows a missing reel as a problem', () => {
    const wrapper = mountPreview({ formats: [{ format: 'reel', problem: 'reel.mp4 is missing.' }] })

    expect(wrapper.find('[role="tab"]').exists()).toBe(false)
    expect(wrapper.find('video').exists()).toBe(false)
    expect(wrapper.get('.problem').text()).toContain('reel.mp4 is missing.')
  })
})

describe('the caption preview', () => {
  it('shows the caption with its characters and hashtags against the limits', () => {
    const wrapper = mount(CaptionPreview, { props: { caption: both.caption } })

    expect(wrapper.get('.text').text()).toBe('Moss grows. #moss')
    expect(wrapper.get('.hashtag').text()).toBe('#moss')
    expect(wrapper.get('.count.characters').text()).toBe('17 / 2,200 characters')
    expect(wrapper.get('.count.hashtags').text()).toBe('1 / 30 hashtags')
    expect(wrapper.find('.over').exists()).toBe(false)
  })

  it('folds a long caption as the feed does, and marks a count over its limit', async () => {
    const text = `${'a'.repeat(140)} #one`
    const wrapper = mount(CaptionPreview, { props: { caption: { text, characters: 2300, hashtags: 31, maxCharacters: 2200, maxHashtags: 30 } } })

    expect(wrapper.get('.text').text()).toBe(`${'a'.repeat(125)}… more`)
    await wrapper.get('button.more').trigger('click')
    expect(wrapper.get('.text').text()).toBe(`${text}less`)
    expect(wrapper.get('.count.characters').classes()).toContain('over')
    expect(wrapper.get('.count.hashtags').classes()).toContain('over')
  })

  it('says when the post has no caption', () => {
    expect(mount(CaptionPreview, { props: {} }).get('.problem').text()).toBe('No caption: scheduling needs one.')
  })
})

describe('the details panel', () => {
  it('loads the whole post by its folders and format, and shows it in place of the still', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(both)))
    vi.stubGlobal('fetch', fetchMock)
    const post: CalendarPost = {
      id: calendarId('scheduled/2026-12-21-moss', 'carousel'),
      cf: 'scheduled/2026-12-21-moss',
      alsoIn: [{ dateSource: 'queue', cf: 'approved/moss' }],
      name: 'Moss walls',
      kind: 'carousel',
      date: '2026-12-21',
      state: 'planned',
      caption: 'Moss grows.',
      preview: '/api/preview?id=moss',
    }
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [post] }, attachTo: document.body })
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/post-media?cf=scheduled%2F2026-12-21-moss&cf=approved%2Fmoss&format=carousel')
    const panel = wrapper.get('[aria-label="Post details"]')
    expect(panel.findAll('.slide')).toHaveLength(4)
    expect(panel.find('img.preview').exists()).toBe(false)
    expect(panel.get('.caption-preview .text').text()).toBe('Moss grows. #moss')
    wrapper.unmount()
  })

  it('keeps the still and says so when the whole post cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    const post: CalendarPost = { id: calendarId('drafts/x', 'image'), cf: 'drafts/x', name: 'X', kind: 'image', date: '2026-12-21', state: 'planned', preview: '/api/preview?id=x' }
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [post] }, attachTo: document.body })
    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    await flushPromises()

    const panel = wrapper.get('[aria-label="Post details"]')
    expect(panel.get('img.preview').attributes('src')).toBe('/api/preview?id=x')
    expect(panel.get('.media-failed').text()).toBe('The whole post could not be loaded: only its first still is shown.')
    wrapper.unmount()
  })
})

describe('the render version', () => {
  it('dates the format on show in the profile time zone, so the owner knows it is the latest render', async () => {
    const { activeProfile } = await import('../src/shell/profile')
    activeProfile.timeZone = 'Europe/Rome'
    const dated: PostMedia = {
      ...both,
      formats: [{ ...both.formats[0], renderedAt: '2026-12-19T17:42:00.000Z' }, { ...both.formats[1], renderedAt: '2026-12-16T12:00:00.000Z' }],
    }
    const wrapper = mountPreview(dated)
    expect(wrapper.get('.render-version').text()).toBe('Rendered Sat 19 Dec 2026, 18:42')
    await wrapper.findAll('[role="tab"]')[1].trigger('click')
    expect(wrapper.get('.render-version').text()).toBe('Rendered Wed 16 Dec 2026, 13:00')
    activeProfile.timeZone = undefined
  })

  it('says nothing when the format has no render version', () => {
    expect(mountPreview().find('.render-version').exists()).toBe(false)
  })
})
