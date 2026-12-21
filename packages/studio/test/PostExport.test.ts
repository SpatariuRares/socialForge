// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PostDetails from '../src/publishing/components/PostDetails.vue'
import type { CalendarPost } from '../shared/calendar'
import type { PostMedia } from '../shared/postMedia'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

const CAPTION = 'Twelve skills from GitHub.\n\nSave it for later. #github #skills'

const slides = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    media: { file: `post-${index + 1}.jpg`, url: `/api/media?file=post-${index + 1}.jpg`, kind: 'image' as const },
  }))

const carouselMedia = (count = 12): PostMedia => ({
  formats: [{ format: 'carousel', slides: slides(count) }],
  caption: { text: CAPTION, characters: CAPTION.length, hashtags: 2, maxCharacters: 2200, maxHashtags: 30 },
})

const big: CalendarPost = {
  id: calendarId('approved/2026-12-21-skill-github-dicembre', 'carousel'), cf: 'approved/2026-12-21-skill-github-dicembre', name: 'Skill GitHub',
  kind: 'carousel', date: '2026-12-21', state: 'planned', readiness: 'approved', slides: 12, overSlideLimit: true,
}

function serve(media: PostMedia): void {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(media), { status: 200 })))
}

async function details(post: CalendarPost) {
  const wrapper = mount(PostDetails, { props: { post }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the plan B export in the details', () => {
  it('offers the slides as one ZIP and the caption on a carousel over 10 slides', async () => {
    serve(carouselMedia())
    const panel = (await details(big)).get('.export')

    const download = panel.get('a.download')
    expect(download.text()).toBe('Download 12 slides (ZIP)')
    expect(download.attributes('href')).toBe('/api/export?cf=approved%2F2026-12-21-skill-github-dicembre&format=carousel')
    expect(download.attributes('download')).toBe('')
    expect(panel.text()).toContain('After publishing by hand, mark it as published with its link.')
  })

  it('copies the whole caption with one click', async () => {
    serve(carouselMedia())
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const wrapper = await details(big)

    await wrapper.get('.export button.copy-caption').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith(CAPTION)
    expect(wrapper.get('.export button.copy-caption').text()).toBe('Caption copied')
  })

  it('offers the reel of a queued item that failed, next to its reason', async () => {
    serve({ formats: [{ format: 'reel', video: { file: 'reel.mp4', url: '/api/media?file=reel.mp4', kind: 'video' } }] })
    const failed: CalendarPost = {
      id: queueCalendarId('2026-12-21-harbour-post'), cf: 'approved/2026-12-21-harbour', name: 'harbour', kind: 'reel', date: '2026-12-21',
      state: 'queued', dateSource: 'queue', queueItem: '2026-12-21-harbour-post',
      lastRound: { status: 'failed', error: '400: unsupported media', at: '2026-12-19T09:00:00.000Z' },
    }
    const wrapper = await details(failed)

    const note = wrapper.get('.failed-note')
    expect(note.element.nextElementSibling).toBe(wrapper.get('.export').element)
    expect(wrapper.get('.export a.download').text()).toBe('Download the reel')
    expect(wrapper.get('.export a.download').attributes('href')).toBe('/api/export?cf=approved%2F2026-12-21-harbour&format=reel')
    expect(wrapper.find('.export button.copy-caption').exists()).toBe(false)
  })

  it('names the problem instead of a download when a slide is missing', async () => {
    const media = carouselMedia()
    if (media.formats[0].format === 'carousel') media.formats[0].slides[4] = { number: 5, problem: 'post-5 is missing.' }
    serve(media)
    const panel = (await details(big)).get('.export')

    expect(panel.find('a.download').exists()).toBe(false)
    expect(panel.get('.export-problem').text()).toBe('Cannot export: post-5 is missing.')
  })

  it('is not offered on a post Studio can publish', async () => {
    serve(carouselMedia(8))
    const wrapper = await details({ ...big, slides: 8, overSlideLimit: undefined })

    expect(wrapper.find('.export').exists()).toBe(false)
  })
})
