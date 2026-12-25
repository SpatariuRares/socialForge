import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStudioServer } from '../server/app'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import { createPostRecorder } from '../server/publishing/recordPost'
import { createScheduler } from '../server/publishing/scheduling'
import { queueStoreFromConfig } from '../server/publishing/scheduling/chooseStore'
import { calendarId } from '../shared/postIdentity'
import type { InstagramMedia } from '../server/publishing/sources/instagram'
import type { R2Config } from '../server/publishing/scheduling/r2Store'
import type { CalendarData } from '../shared/calendar'
import { readFollow } from '../../../contracts/analytics/follow'
import { fakeS3, type FakeS3 } from './fakeS3'
import { offPlanAnalytics } from '../server/analytics/offPlan'

const FOLLOW = 'queue/analytics/follow.json'
const carouselCf = 'published/2026-12-20-bitter-lesson'
const reelCf = 'published/2026-12-18-harbour-lights'

const carousel: InstagramMedia & { username: string } = {
  id: '17900000001',
  timestamp: '2026-12-20T08:15:00+0000',
  media_type: 'CAROUSEL_ALBUM',
  media_product_type: 'FEED',
  permalink: 'https://www.instagram.com/p/BITTER/',
  caption: 'The bitter lesson, drawn freehand.',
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
const r2: R2Config = {
  accountId: 'testaccount', accessKeyId: 'test-access-key-id', secretAccessKey: 'test-secret-access-key',
  publicBucket: 'media', privateBucket: 'queue', publicUrl: 'https://media.example.org',
}

let root: string
let contentDir: string
let server: Server
let baseUrl: string
let s3: FakeS3
let media: InstagramMedia[]

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}
const publication = (url: string, date: string, formats: string[]) => JSON.stringify({ url, date, account: 'example.page', formats })

async function start(withR2 = true) {
  const fetch = async () => new Response(JSON.stringify({ data: media }))
  const calendar = createProfileCalendar(
    { project: { contentDir }, timeZone: 'UTC', ...(withR2 && { r2 }) },
    { r2: { fetch: s3.fetch }, instagram: { token: 'secret-token-123', fetch } },
  )
  server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

async function loadCalendar(): Promise<CalendarData> {
  const response = await fetch(`${baseUrl}/api/calendar`)
  expect(response.status).toBe(200)
  return response.json()
}

const followPuts = () => s3.requests.filter((request) => request.method === 'PUT' && `${request.bucket}/${request.key}` === FOLLOW)

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-follow-list-'))
  contentDir = join(root, 'content')
  s3 = fakeS3()
  media = [carousel, reel]
  await write(join(contentDir, carouselCf, 'publication.json'), publication(carousel.permalink!, '2026-12-20', ['carousel']))
  await write(join(contentDir, reelCf, 'publication.json'), publication(reel.permalink!, '2026-12-18', ['reel']))
})

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

describe('Studio hands the collector the posts to follow', () => {
  it('writes analytics/follow.json in the private bucket from the resolved insights.json entries', async () => {
    await start()

    await loadCalendar()

    const text = s3.text(FOLLOW)!
    expect(readFollow(text)).toEqual({
      ok: true,
      schedule: '2-7-28',
      skipped: [],
      posts: [
        { post: reelCf, format: 'reel', id: '17900000002', published: '2026-12-18T17:30:00+00:00' },
        { post: carouselCf, format: 'carousel', id: '17900000001', published: '2026-12-20T08:15:00+00:00' },
      ],
    })
    // The first follow list is created only if none exists: another Studio's is never overwritten.
    expect(followPuts().map((request) => request.headers['if-none-match'])).toEqual(['*'])
  })

  it('writes nothing again while the list is unchanged', async () => {
    await start()
    await loadCalendar()
    await loadCalendar()

    expect(followPuts()).toHaveLength(1)
  })

  it('times an entry already in insights.json from the media timestamp, and skips one whose media is not of the account, or of a single image', async () => {
    // The same instant, written by hand in another offset: the follow list takes Instagram's.
    await write(
      join(contentDir, carouselCf, 'insights.json'),
      JSON.stringify({ carousel: { id: '17900000001', permalink: carousel.permalink, published: '2026-12-20T09:15:00+01:00', readings: {} } }),
    )
    const elsewhere = 'published/2026-11-02-by-hand'
    await write(join(contentDir, elsewhere, 'publication.json'), publication('https://www.instagram.com/p/GONE/', '2026-11-02', ['carousel', 'image']))
    await write(
      join(contentDir, elsewhere, 'insights.json'),
      JSON.stringify({ carousel: { id: '17900000007', published: '2026-11-02T10:00:00Z', readings: {} }, image: { id: '17900000008', published: '2026-11-02T10:00:00Z' }, reel: { id: '17900000009' } }),
    )
    await start()

    await loadCalendar()

    const read = readFollow(s3.text(FOLLOW)!)
    expect(read.ok && read.posts.map(({ post, format, id, published }) => [post, format, id, published])).toEqual([
      [reelCf, 'reel', '17900000002', '2026-12-18T17:30:00+00:00'],
      [carouselCf, 'carousel', '17900000001', '2026-12-20T08:15:00+00:00'],
    ])
  })

  it('replaces the list only at the version it read, and shows a failed write as a problem of the calendar', async () => {
    media = [...media, { ...carousel, id: '17900000010', timestamp: '2026-12-21T08:00:00+0000', permalink: 'https://www.instagram.com/p/THIRD/' }]
    await start()
    await loadCalendar()
    const [{ etag }] = [s3.object(FOLLOW)!]
    await write(join(contentDir, 'published/2026-12-21-third', 'insights.json'), JSON.stringify({ carousel: { id: '17900000010', published: '2026-12-21T08:00:00Z', readings: {} } }))
    await write(join(contentDir, 'published/2026-12-21-third', 'publication.json'), publication('https://www.instagram.com/p/THIRD/', '2026-12-21', ['carousel']))
    s3.failNext('PUT', FOLLOW, 500)

    const failed = await loadCalendar()

    expect(failed.problems).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'analytics', path: 'queue/analytics/follow.json', message: expect.stringContaining('500') })]))
    expect(s3.object(FOLLOW)!.etag).toBe(etag)

    await loadCalendar()
    expect(followPuts().at(-1)!.headers['if-match']).toBe(etag)
    const read = readFollow(s3.text(FOLLOW)!)
    expect(read.ok && read.posts.map((post) => post.id)).toContain('17900000010')
  })

  it('creates no follow list while nothing is followed', async () => {
    await rm(join(contentDir, 'published'), { recursive: true })
    // A media of the account with no post folder is followed as off-plan: here there is none.
    media = []
    await start()

    await loadCalendar()

    expect(followPuts()).toEqual([])
  })

  it('follows an entry from the media timestamp even when its hand-written publication time disagrees', async () => {
    await write(join(contentDir, carouselCf, 'insights.json'), JSON.stringify({ carousel: { id: '17900000001', published: '2026-12-21T08:15:00Z', readings: {} } }))
    await start()

    await loadCalendar()

    const read = readFollow(s3.text(FOLLOW)!)
    expect(read.ok && read.posts.find((post) => post.id === '17900000001')?.published).toBe('2026-12-20T08:15:00+00:00')
  })

  it('never touches R2 without a connected queue', async () => {
    await start(false)

    await loadCalendar()

    expect(s3.requests).toEqual([])
  })
})

describe('a publication recorded in Studio', () => {
  const draftCf = 'drafts/2026-12-21-third'
  const third: InstagramMedia & { username: string } = {
    id: '17900000020',
    timestamp: '2026-12-21T09:00:00+0000',
    media_type: 'CAROUSEL_ALBUM',
    media_product_type: 'FEED',
    permalink: 'https://www.instagram.com/p/THIRD/',
    caption: 'A third post, published from the phone.',
    username: 'example.page',
  }

  it('is followed as soon as it is recorded, before any calendar load', async () => {
    media = [carousel, reel, third]
    await write(join(contentDir, draftCf, 'copy.json'), JSON.stringify({ formats: ['carousel'], caption: third.caption }))
    const instagram = async () => new Response(JSON.stringify({ data: media }))
    const calendar = createProfileCalendar(
      { project: { contentDir }, timeZone: 'UTC', r2, recording: true },
      { r2: { fetch: s3.fetch }, instagram: { token: 'secret-token-123', fetch: instagram } },
    )
    const recorder = createPostRecorder({ loadCalendar: calendar.forScheduling, files: calendar.files, account: 'example.page', timeZone: 'UTC' })
    server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay, recorder })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    const response = await fetch(`${baseUrl}/api/publication/post/record`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ post: calendarId(draftCf, 'carousel') }),
    })

    expect((await response.json()).status).toBe('recorded')
    const read = readFollow(s3.text(FOLLOW)!)
    expect(read.ok && read.posts.find((post) => post.id === '17900000020')).toEqual({
      post: 'published/2026-12-21-third', format: 'carousel', id: '17900000020', published: '2026-12-21T09:00:00+00:00',
    })
  })

  it('is followed as soon as a published queue item is recorded, before any calendar load', async () => {
    const itemId = '2026-12-21-third-carousel'
    const approvedCf = 'approved/2026-12-21-third'
    media = [carousel, reel, third]
    await write(join(contentDir, approvedCf, 'copy.json'), '{}')
    s3.put('queue/manifest.json', JSON.stringify({ version: 1, items: [{
      id: itemId, kind: 'post', at: '2026-12-21T10:00:00+01:00', name: 'Third', cf: approvedCf, caption: third.caption,
      files: ['https://media.example.org/third-1.jpg', 'https://media.example.org/third-2.jpg'], keys: ['third-1.jpg', 'third-2.jpg'],
    }] }))
    s3.put('queue/published.json', JSON.stringify({ version: 1, items: { [itemId]: { media: third.id, permalink: third.permalink } } }))
    const instagram = async () => new Response(JSON.stringify({ data: media }))
    const calendar = createProfileCalendar(
      { project: { contentDir }, timeZone: 'UTC', r2, scheduling: { times: [] } },
      { r2: { fetch: s3.fetch }, instagram: { token: 'secret-token-123', fetch: instagram } },
    )
    const scheduler = createScheduler({
      store: queueStoreFromConfig({ r2 }, { fetch: s3.fetch })!.store,
      loadCalendar: calendar.forScheduling,
      files: calendar.files,
      config: { times: [], spacingMinutes: 120, account: 'example.page' },
    })
    server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay, scheduler })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    const response = await fetch(`${baseUrl}/api/publication/record`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ item: itemId }),
    })

    expect((await response.json()).status).toBe('recorded')
    const read = readFollow(s3.text(FOLLOW)!)
    expect(read.ok && read.posts.find((post) => post.id === third.id)).toEqual({
      post: 'published/2026-12-21-third', format: 'carousel', id: third.id, published: '2026-12-21T09:00:00+00:00',
    })
  })
})

describe('a post published on Instagram outside Studio', () => {
  const offPlan: InstagramMedia & { username: string } = {
    id: '18022935107972871',
    timestamp: '2026-12-23T11:00:00+0000',
    media_type: 'CAROUSEL_ALBUM',
    media_product_type: 'FEED',
    permalink: 'https://www.instagram.com/p/OFFPLAN/',
    caption: 'A team of agents, and I did the paperwork.',
    username: 'example.page',
  }

  it('is followed by the collector under its calendar folder, though it has no post folder', async () => {
    media = [carousel, reel, offPlan]
    await start()

    await loadCalendar()

    const read = readFollow(s3.text(FOLLOW)!)
    expect(read.ok && read.posts.find((post) => post.id === offPlan.id)).toEqual({
      post: `instagram/${offPlan.id}`, format: 'carousel', id: offPlan.id, published: '2026-12-23T11:00:00+00:00',
    })
  })

  it('has its Analytics row from the readings the collector stored', async () => {
    media = [carousel, reel, offPlan]
    s3.put(`queue/analytics/readings/${offPlan.id}.json`, JSON.stringify({
      version: 1, id: offPlan.id, format: 'carousel', published: '2026-12-23T11:00:00+00:00',
      readings: { 2: { at: '2026-12-25T11:30:00Z', age_days: 2.02, metrics: { views: 120, reach: 80 } } },
    }))
    const fetch = async () => new Response(JSON.stringify({ data: media }))
    const calendar = createProfileCalendar(
      { project: { contentDir }, timeZone: 'UTC', r2 },
      { r2: { fetch: s3.fetch }, instagram: { token: 'secret-token-123', fetch } },
    )

    const { posts, problems } = await offPlanAnalytics(calendar.forScheduling, calendar.readings!)()

    expect(problems).toEqual([])
    expect(posts).toEqual([{
      path: `instagram/${offPlan.id}`, format: 'carousel', permalink: offPlan.permalink, published: '2026-12-23T11:00:00+00:00',
      hook: expect.any(String), days: [2], day: 2, at: '2026-12-25T11:30:00Z', metrics: { views: 120, reach: 80 },
      readings: { 2: { views: 120, reach: 80 } },
    }])
  })
})
