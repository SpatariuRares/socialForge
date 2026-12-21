import { describe, expect, it, vi } from 'vitest'
import { readProjectCalendar } from '../server/publishing/project'
import { exampleContentDir } from './contract'
import type { CalendarPost } from '../shared/calendar'
import { fetchPublishedMedia, placeInstagramMedia, withInstagram, type InstagramMedia } from '../server/publishing/sources/instagram'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

/** A simulated Graph API: answers each URL from `pages`, records the URLs it was asked. */
function simulatedApi(pages: Record<string, unknown>, status = 200) {
  const asked: URL[] = []
  const fetch = async (input: string | URL): Promise<Response> => {
    const url = new URL(String(input))
    asked.push(url)
    const key = `${url.pathname}${url.searchParams.get('after') ? `?after=${url.searchParams.get('after')}` : ''}`
    const body = pages[key]
    if (body === undefined) return new Response('{}', { status: 404 })
    return new Response(JSON.stringify(body), { status })
  }
  return { fetch, asked }
}

const reel: InstagramMedia = {
  id: '1001',
  timestamp: '2026-12-18T17:30:00+0000',
  media_type: 'VIDEO',
  media_product_type: 'REELS',
  permalink: 'https://www.instagram.com/reel/EXAMPLE_2/',
}
const image: InstagramMedia = {
  id: '1002',
  timestamp: '2026-12-20T09:00:00+0000',
  media_type: 'IMAGE',
  media_product_type: 'FEED',
  permalink: 'https://www.instagram.com/p/EXAMPLE1/',
}

describe('fetchPublishedMedia', () => {
  it('reads every page of the user media endpoint with the needed fields', async () => {
    const api = simulatedApi({
      '/v27.0/me/media': { data: [image], paging: { cursors: { after: 'A' }, next: 'https://graph.instagram.com/v27.0/me/media?after=A&access_token=secret' } },
      '/v27.0/me/media?after=A': { data: [reel], paging: { cursors: { before: 'A' } } },
    })

    const media = await fetchPublishedMedia({ token: 'secret', fetch: api.fetch })

    expect(media).toEqual([image, reel])
    expect(api.asked).toHaveLength(2)
    const first = api.asked[0]
    expect(first.host).toBe('graph.instagram.com')
    expect(first.searchParams.get('fields')).toBe('id,timestamp,media_type,media_product_type,permalink,caption,username')
    expect(first.searchParams.get('access_token')).toBe('secret')
  })

  it('fails with the API message and never the token', async () => {
    const api = simulatedApi({ '/v27.0/me/media': { error: { message: 'Invalid OAuth access token.' } } }, 400)

    const failure = fetchPublishedMedia({ token: 'secret', fetch: api.fetch })

    await expect(failure).rejects.toThrow('Instagram API, HTTP 400: Invalid OAuth access token.')
    await expect(failure).rejects.not.toThrow(/secret/)
  })
})

const recorded = (cf: string, kind: CalendarPost['kind'], date: string, permalink?: string): CalendarPost => ({
  id: calendarId(cf, kind), cf, name: cf, kind, date, state: 'published', ...(permalink ? { permalink } : {}),
})

describe('placeInstagramMedia', () => {
  it.each([
    ['/p/', '/reels/'],
    ['/reels/', '/reel/'],
    ['/reel/', '/p/'],
  ])('matches a permalink under %s to the same shortcode under %s', (recordedPath, mediaPath) => {
    const known = [recorded('published/a', 'image', '2026-12-20', `https://www.instagram.com${recordedPath}EXAMPLE1/`)]
    const media = { ...image, timestamp: '2026-11-01T10:00:00+0000', permalink: `https://www.instagram.com${mediaPath}EXAMPLE1/` }

    const posts = placeInstagramMedia(known, [media], { timeZone: 'UTC' })

    expect(posts).toEqual([{ ...known[0], published: { media: '1002', permalink: media.permalink } }])
  })

  it('matches a media to the known post whose publication.json has its permalink', () => {
    const known = [recorded('published/a', 'image', '2026-12-20', 'https://www.instagram.com/p/EXAMPLE1/')]
    // The API may answer with another path for the same shortcode.
    const media = { ...image, permalink: 'https://www.instagram.com/reel/EXAMPLE1/' }

    const posts = placeInstagramMedia(known, [media], { timeZone: 'UTC' })

    expect(posts).toEqual([{ ...known[0], published: { media: '1002', permalink: media.permalink } }])
  })

  it('marks a media that matches no known post as off-plan, on its day and with its format', () => {
    const posts = placeInstagramMedia([], [reel, { ...image, id: '1003', media_type: 'CAROUSEL_ALBUM', permalink: 'https://www.instagram.com/p/OTHER/' }], { timeZone: 'Europe/Rome' })

    expect(posts).toEqual([
      { id: calendarId('instagram/1001', 'reel'), cf: 'instagram/1001', name: 'EXAMPLE_2', kind: 'reel', date: '2026-12-18', state: 'published', offPlan: true, dateSource: 'instagram', published: { media: '1001', permalink: reel.permalink } },
      { id: calendarId('instagram/1003', 'carousel'), cf: 'instagram/1003', name: 'OTHER', kind: 'carousel', date: '2026-12-20', state: 'published', offPlan: true, dateSource: 'instagram', published: { media: '1003', permalink: 'https://www.instagram.com/p/OTHER/' } },
    ])
  })

  it('takes the day in the configured time zone', () => {
    const late = { ...reel, timestamp: '2026-12-18T23:30:00+0000', permalink: undefined }

    expect(placeInstagramMedia([], [late], { timeZone: 'Europe/Rome' })[0].date).toBe('2026-12-19')
    expect(placeInstagramMedia([], [late], { timeZone: 'UTC' })[0].date).toBe('2026-12-18')
  })

  it('matches the other format of a multi-format post by day and format', () => {
    // publication.json holds one permalink; the second format is its own media.
    const url = 'https://www.instagram.com/p/EXAMPLE-3/'
    const known = [recorded('published/b', 'carousel', '2026-12-16', url), recorded('published/b', 'reel', '2026-12-16', url)]
    const carousel = { ...image, id: '2001', media_type: 'CAROUSEL_ALBUM', timestamp: '2026-12-16T10:00:00+0000', permalink: 'https://www.instagram.com/p/EXAMPLE-3/' }
    const second = { ...reel, id: '2002', timestamp: '2026-12-16T10:05:00+0000', permalink: 'https://www.instagram.com/reel/SECOND/' }
    const offPlan = { ...reel, id: '2003', timestamp: '2026-12-16T20:00:00+0000', permalink: 'https://www.instagram.com/reel/THIRD/' }

    const posts = placeInstagramMedia(known, [offPlan, second, carousel], { timeZone: 'UTC' })

    // When several media could fill the same post, the earliest one of the day does.
    expect(posts.map((p) => [p.id, p.published?.media, p.offPlan ?? false])).toEqual([
      [calendarId('published/b', 'carousel'), '2001', false],
      [calendarId('published/b', 'reel'), '2002', false],
      [calendarId('instagram/2003', 'reel'), '2003', true],
    ])
  })

  it('matches a media first by the media id another source recorded', () => {
    // The queue's published.json links an item to its media; no permalink needed.
    const queued: CalendarPost = { id: calendarId('queue/q1', 'reel'), cf: '', name: 'q1', kind: 'reel', date: '2026-12-21', state: 'published', published: { media: '1001' } }

    const posts = placeInstagramMedia([queued], [reel], { timeZone: 'UTC' })

    expect(posts).toEqual([{ ...queued, published: { media: '1001', permalink: reel.permalink } }])
  })

  it('dates only off-plan posts by Instagram: a matched post keeps its own date', () => {
    // The media went out a day late; the queue item it matches keeps its `at`.
    const queued: CalendarPost = { id: queueCalendarId('q1'), cf: 'q1', name: 'q1', kind: 'reel', date: '2026-12-17', time: '12:30', state: 'published', dateSource: 'queue', published: { media: '1001' } }

    const posts = placeInstagramMedia([queued], [reel, { ...image, id: '1003' }], { timeZone: 'UTC' })

    expect(posts.map((p) => [p.id, p.date, p.dateSource])).toEqual([
      [queueCalendarId('q1'), '2026-12-17', 'queue'],
      [calendarId('instagram/1003', 'image'), '2026-12-20', 'instagram'],
    ])
  })

  it('never matches a planned post by day and format alone', () => {
    // A dated folder has no permalink or media id: nothing links it to the media of its day, so that media stays off-plan.
    const planned: CalendarPost = { id: calendarId('out/x', 'reel'), cf: 'out/x', name: 'x', kind: 'reel', date: '2026-12-18', state: 'planned' }

    const posts = placeInstagramMedia([planned], [reel], { timeZone: 'UTC' })

    expect(posts).toEqual([planned, expect.objectContaining({ id: calendarId('instagram/1001', 'reel'), offPlan: true })])
  })

  it('leaves out stories, ads and media of an unknown kind', () => {
    const others = [
      { ...reel, id: '3001', media_product_type: 'STORY' },
      { ...reel, id: '3002', media_product_type: 'AD' },
      { ...reel, id: '3003', media_type: 'SOMETHING', media_product_type: 'FEED' },
    ]

    expect(placeInstagramMedia([], others, { timeZone: 'UTC' })).toEqual([])
  })
})

describe('withInstagram', () => {
  const project = () => readProjectCalendar({ contentDir: exampleContentDir })

  it('adds the media of the account to the project calendar, matched or off-plan', async () => {
    const api = simulatedApi({ '/v27.0/me/media': { data: [image, reel] } })

    const calendar = await withInstagram(project, { token: 'secret', fetch: api.fetch, timeZone: 'UTC' })()

    expect(calendar.posts).toEqual([
      expect.objectContaining({ id: calendarId('instagram/1001', 'reel'), date: '2026-12-18', offPlan: true, dateSource: 'instagram' }),
      {
        id: calendarId('published/2026-12-20-example-image', 'image'),
        cf: 'published/2026-12-20-example-image',
        name: 'Example image',
        kind: 'image',
        date: '2026-12-20',
        state: 'published',
        dateSource: 'publication',
        permalink: 'https://www.instagram.com/p/EXAMPLE1/',
        published: { media: '1002', permalink: 'https://www.instagram.com/p/EXAMPLE1/' },
      },
      // Planned posts dated by their folder name are never matched by day alone.
      expect.objectContaining({ cf: 'approved/2026-12-22-example-reel', state: 'planned', dateSource: 'folder' }),
      expect.objectContaining({ cf: 'drafts/2026-12-23-example-carousel', state: 'planned', dateSource: 'folder' }),
    ])
  })

  it('keeps the calendar when the API fails, with a problem of the Instagram source and a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const api = simulatedApi({ '/v27.0/me/media': { error: { message: 'down' } } }, 500)
    try {
      const calendar = await withInstagram(project, { token: 'secret', fetch: api.fetch })()

      const base = await project()
      expect(calendar).toEqual({
        ...base,
        problems: [...(base.problems ?? []), { source: 'instagram', path: 'Instagram API', message: 'Instagram API, HTTP 500: down' }],
      })
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Instagram API, HTTP 500: down'))
    } finally {
      warn.mockRestore()
    }
  })
})
