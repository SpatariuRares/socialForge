import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStudioServer } from '../server/app'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import type { InstagramMedia } from '../server/publishing/sources/instagram'
import type { AttentionItem } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

const TOKEN = 'secret-token-123'
const carouselCf = 'published/2026-12-20-bitter-lesson'
const reelCf = 'published/2026-12-18-harbour-lights'

const carousel: InstagramMedia & { username: string } = {
  id: '17900000001',
  timestamp: '2026-12-20T08:15:00+0000',
  media_type: 'CAROUSEL_ALBUM',
  media_product_type: 'FEED',
  permalink: 'https://www.instagram.com/p/BITTER/',
  caption: 'The bitter lesson, drawn freehand.\n\n#ai #research',
  username: 'example.page',
}
const reel: InstagramMedia & { username: string } = {
  id: '17900000002',
  timestamp: '2026-12-18T17:30:00+0000',
  media_type: 'VIDEO',
  media_product_type: 'REELS',
  permalink: 'https://www.instagram.com/reel/HARBOUR/',
  caption: 'Harbour lights at dusk.',
  username: 'example.page',
}

let root: string
let contentDir: string
let server: Server
let baseUrl: string
let media: InstagramMedia[]

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

const publication = (url: string, date: string, formats: string[], account = 'example.page') =>
  JSON.stringify({ url, date, account, formats })

async function start() {
  const fetch = async (url: string) => {
    expect(new URL(url).pathname).toBe('/v27.0/me/media')
    return new Response(JSON.stringify({ data: media }))
  }
  const calendar = createProfileCalendar({ project: { contentDir }, timeZone: 'UTC' }, { instagram: { token: TOKEN, fetch } })
  server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-media-resolution-'))
  contentDir = join(root, 'content')
  media = [carousel, reel]
  await write(join(contentDir, carouselCf, 'publication.json'), publication(carousel.permalink!, '2026-12-20', ['carousel']))
  await write(join(contentDir, reelCf, 'publication.json'), publication(reel.permalink!, '2026-12-18', ['reel']))
})

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

async function loadCalendar(): Promise<{ text: string; attention: AttentionItem[] }> {
  const response = await fetch(`${baseUrl}/api/calendar`)
  expect(response.status).toBe(200)
  const text = await response.text()
  return { text, attention: JSON.parse(text).attention ?? [] }
}

const insightsOf = async (cf: string) => JSON.parse(await readFile(join(contentDir, cf, 'insights.json'), 'utf8'))
const filesOf = (cf: string) => readdir(join(contentDir, cf))
const unresolved = (attention: AttentionItem[]) => attention.filter((item) => item.kind === 'media-unresolved')

describe('resolve recorded publications to their Instagram media', () => {
  it('keeps the verified media ID, permalink and publication time of a recorded carousel and reel in insights.json', async () => {
    await start()

    const { attention } = await loadCalendar()

    expect(unresolved(attention)).toEqual([])
    expect(await insightsOf(carouselCf)).toEqual({
      carousel: {
        id: '17900000001',
        permalink: 'https://www.instagram.com/p/BITTER/',
        published: '2026-12-20T08:15:00+00:00',
        hook: 'The bitter lesson, drawn freehand.',
        readings: {},
      },
    })
    expect(await insightsOf(reelCf)).toEqual({
      reel: {
        id: '17900000002',
        permalink: 'https://www.instagram.com/reel/HARBOUR/',
        published: '2026-12-18T17:30:00+00:00',
        hook: 'Harbour lights at dusk.',
        readings: {},
      },
    })
  })

  it.each([
    ['a missing match', () => { media = [reel] }, 'no media of the connected account at https://www.instagram.com/p/BITTER/'],
    ['a format mismatch', () => { media = [{ ...carousel, media_type: 'VIDEO', media_product_type: 'REELS' }, reel] }, 'the media at https://www.instagram.com/p/BITTER/ is a reel, not a carousel'],
    ['an ambiguous match', () => { media = [carousel, { ...carousel, id: '17900000009' }, reel] }, '2 media match https://www.instagram.com/p/BITTER/: the carousel is not guessed'],
    ['another account', () => { media = [{ ...carousel, username: 'someone.else' }, reel] }, 'the media at https://www.instagram.com/p/BITTER/ is published by @someone.else, not @example.page'],
  ])('shows %s in Needs attention with the reason and changes no file', async (_case, arrange, reason) => {
    arrange()
    await start()
    const before = await filesOf(carouselCf)

    const { attention } = await loadCalendar()

    expect(unresolved(attention)).toEqual([
      {
        kind: 'media-unresolved',
        post: calendarId(carouselCf, 'carousel'),
        date: '2026-12-20',
        path: `${carouselCf}/insights.json`,
        message: `${reason}: its Insights cannot be read; nothing was changed`,
      },
    ])
    expect(await filesOf(carouselCf)).toEqual(before)
  })

  it('never overwrites the readings or fields of an existing entry, and a second load changes nothing', async () => {
    const manual = {
      carousel: { id: '17900000001', published: '2026-12-20T09:15:00+01:00', readings: { '7': { at: '2026-12-27T09:15:00+00:00', age_days: 7, metrics: { views: 0 } } } },
      image: { id: 'kept', readings: {} },
    }
    await write(join(contentDir, carouselCf, 'insights.json'), JSON.stringify(manual))
    await start()

    await loadCalendar()
    const first = await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')
    await loadCalendar()

    expect(JSON.parse(first)).toEqual({
      carousel: { ...manual.carousel, permalink: 'https://www.instagram.com/p/BITTER/', hook: 'The bitter lesson, drawn freehand.' },
      image: manual.image,
    })
    expect(await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')).toBe(first)
  })

  it('leaves an entry that names another media as it is, and shows it in Needs attention', async () => {
    const other = JSON.stringify({ carousel: { id: '999', readings: {} } })
    await write(join(contentDir, carouselCf, 'insights.json'), other)
    await start()

    const { attention } = await loadCalendar()

    expect(unresolved(attention).map((item) => item.message)).toEqual([
      'insights.json names media 999 for the carousel, Instagram has 17900000001 at https://www.instagram.com/p/BITTER/: its Insights cannot be read; nothing was changed',
    ])
    expect(await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')).toBe(other)
  })

  it('leaves an entry whose publication time disagrees with the media timestamp as it is, and shows it in Needs attention', async () => {
    const handWritten = JSON.stringify({ carousel: { id: '17900000001', published: '2026-12-20T12:00:00+00:00', readings: {} } })
    await write(join(contentDir, carouselCf, 'insights.json'), handWritten)
    await start()

    const { attention } = await loadCalendar()

    expect(unresolved(attention).map((item) => item.message)).toEqual([
      'insights.json has 2026-12-20T12:00:00+00:00 as the publication time of the carousel, Instagram has 2026-12-20T08:15:00+00:00 at https://www.instagram.com/p/BITTER/: its Insights cannot be read; nothing was changed',
    ])
    expect(await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')).toBe(handWritten)
  })

  it('leaves an insights.json that is not valid JSON untouched', async () => {
    await write(join(contentDir, carouselCf, 'insights.json'), '{ broken')
    await start()

    const { attention } = await loadCalendar()

    expect(unresolved(attention).map((item) => item.message)).toEqual(['insights.json is not valid JSON: its Insights cannot be read; nothing was changed'])
    expect(await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')).toBe('{ broken')
  })

  it('never puts the token in a response or a log, even when the API fails', async () => {
    const logs = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(console, 'log')]
    media = [reel]
    await start()
    const { text } = await loadCalendar()
    server.close()
    const failing = async (url: string) => new Response(JSON.stringify({ error: { message: `bad token ${new URL(url).searchParams.get('access_token')}` } }), { status: 400 })
    const calendar = createProfileCalendar({ project: { contentDir }, timeZone: 'UTC' }, { instagram: { token: TOKEN, fetch: failing } })
    server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const failed = await loadCalendar()

    expect(text).not.toContain(TOKEN)
    expect(failed.text).not.toContain(TOKEN)
    expect(unresolved(failed.attention)).toEqual([])
    await expect(readFile(join(contentDir, carouselCf, 'insights.json'))).rejects.toThrow()
    for (const log of logs) expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN)
    logs.forEach((log) => log.mockRestore())
  })

  describe('a post published as both a carousel and a reel', () => {
    const bothCf = 'published/2026-12-22-orbit'
    const orbitCarousel = { ...carousel, id: '17900000010', timestamp: '2026-12-22T08:00:00+0000', permalink: 'https://www.instagram.com/p/ORBIT/', caption: 'Orbit, in ten slides.\n\n#space' }
    const orbitReel = { ...reel, id: '17900000011', timestamp: '2026-12-22T18:00:00+0000', permalink: 'https://www.instagram.com/reel/ORBITREEL/', caption: 'Orbit, in ten slides.\nNow moving.' }
    const otherReel = { ...reel, id: '17900000012', timestamp: '2026-12-22T12:00:00+0000', permalink: 'https://www.instagram.com/reel/OTHER/', caption: 'Something else entirely.' }

    beforeEach(async () => {
      await write(join(contentDir, bothCf, 'publication.json'), publication(orbitCarousel.permalink, '2026-12-22', ['carousel', 'reel']))
      await write(join(contentDir, bothCf, 'copy.json'), JSON.stringify({ formats: ['carousel', 'reel'], caption: 'Orbit, in ten slides.\nWhy it matters.' }))
    })

    it('keeps one entry per format: the permalink gives one, the day and caption the other', async () => {
      media = [carousel, reel, orbitCarousel, orbitReel, otherReel]
      await start()

      const { attention } = await loadCalendar()

      expect(unresolved(attention)).toEqual([])
      expect(await insightsOf(bothCf)).toEqual({
        carousel: { id: '17900000010', permalink: 'https://www.instagram.com/p/ORBIT/', published: '2026-12-22T08:00:00+00:00', hook: 'Orbit, in ten slides.', readings: {} },
        reel: { id: '17900000011', permalink: 'https://www.instagram.com/reel/ORBITREEL/', published: '2026-12-22T18:00:00+00:00', hook: 'Orbit, in ten slides.', readings: {} },
      })
    })

    it('flags the other format when several media of its day carry the caption, and writes nothing for the post', async () => {
      media = [carousel, reel, orbitCarousel, orbitReel, { ...orbitReel, id: '17900000013', permalink: 'https://www.instagram.com/reel/TWIN/' }]
      await start()

      const { attention } = await loadCalendar()

      expect(unresolved(attention)).toEqual([
        {
          kind: 'media-unresolved',
          post: calendarId(bothCf, 'reel'),
          date: '2026-12-22',
          path: `${bothCf}/insights.json`,
          message: '2 reels of 2026-12-22 carry the caption of the post: the reel is not guessed: its Insights cannot be read; nothing was changed',
        },
      ])
      // All formats resolve or none is written: the carousel waits for its reel.
      expect(await filesOf(bothCf)).not.toContain('insights.json')
    })
  })
})
