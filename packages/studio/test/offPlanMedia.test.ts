import { describe, expect, it } from 'vitest'
import { createMediaReader } from '../server/publishing/postMedia'
import { instagramMediaFiles } from '../server/publishing/sources/instagram'

const TOKEN = 'secret-token-123'
const ID = '18022935107972871'

/** A simulated Instagram API: the carousel and its children, by path. */
function api(answers: Record<string, unknown>, status = 200) {
  const asked: string[] = []
  const fetch = async (url: string) => {
    const { pathname } = new URL(url)
    asked.push(url)
    const body = answers[pathname.replace('/v27.0/', '')]
    return new Response(JSON.stringify(body ?? { error: { message: `no ${pathname}` } }), { status: body ? status : 404 })
  }
  return { fetch, asked }
}

const reader = (fetch: (url: string) => Promise<Response>) =>
  createMediaReader({ files: { contentDir: '/nowhere' }, instagram: instagramMediaFiles({ token: TOKEN, fetch }) })

describe('the preview of a post published outside Studio', () => {
  it('shows the slides and the caption Instagram serves, in order', async () => {
    const { fetch } = api({
      [ID]: { media_type: 'CAROUSEL_ALBUM', media_product_type: 'FEED', caption: 'A team of agents. #agents' },
      [`${ID}/children`]: { data: [
        { media_type: 'IMAGE', media_url: 'https://cdn.example/1.jpg' },
        { media_type: 'VIDEO', media_url: 'https://cdn.example/2.mp4', thumbnail_url: 'https://cdn.example/2.jpg' },
      ] },
    })

    const media = await reader(fetch).read([`instagram/${ID}`], 'carousel')

    expect(media.formats).toEqual([{ format: 'carousel', slides: [
      { number: 1, media: { file: 'instagram-1', url: 'https://cdn.example/1.jpg', kind: 'image' } },
      { number: 2, media: { file: 'instagram-2', url: 'https://cdn.example/2.mp4', kind: 'video' } },
    ] }])
    expect(media.caption).toMatchObject({ text: 'A team of agents. #agents', hashtags: 1 })
  })

  it('shows a reel as its video', async () => {
    const { fetch } = api({ [ID]: { media_type: 'VIDEO', media_product_type: 'REELS', media_url: 'https://cdn.example/reel.mp4' } })

    const media = await reader(fetch).read([`instagram/${ID}`], 'reel')

    expect(media.formats).toEqual([{ format: 'reel', video: { file: 'instagram-1', url: 'https://cdn.example/reel.mp4', kind: 'video' } }])
  })

  it('says why when Instagram refuses, never with the token', async () => {
    const fetch = async () => new Response(JSON.stringify({ error: { message: `bad token ${TOKEN}` } }), { status: 400 })

    const media = await reader(fetch).read([`instagram/${ID}`], 'carousel')

    const own = media.formats[0]
    expect(own.format === 'carousel' && own.slides).toEqual([])
    expect(own.problem).toContain('could not be read from Instagram')
    expect(own.problem).not.toContain(TOKEN)
  })

  it('reads only a single off-plan folder from Instagram: a post folder stays on disk', async () => {
    const { fetch, asked } = api({})

    const media = await reader(fetch).read(['published/2026-12-20-bitter-lesson'], 'carousel')

    expect(asked).toEqual([])
    expect(media.formats[0].problem).toBe('No slides: post-1.jpg is missing.')
  })
})
