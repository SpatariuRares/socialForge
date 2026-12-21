import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStudioServer } from '../server/app'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import type { InstagramMedia } from '../server/publishing/sources/instagram'
import type { R2Config } from '../server/publishing/scheduling/r2Store'
import type { CalendarData } from '../shared/calendar'
import { fakeS3, type FakeS3 } from './fakeS3'

const carouselCf = 'published/2026-12-10-bitter-lesson'
const READINGS = 'queue/analytics/readings/17900000001.json'

const carousel: InstagramMedia & { username: string } = {
  id: '17900000001',
  timestamp: '2026-12-10T08:15:00+0000',
  media_type: 'CAROUSEL_ALBUM',
  media_product_type: 'FEED',
  permalink: 'https://www.instagram.com/p/BITTER/',
  caption: 'The bitter lesson, drawn freehand.\nSecond line.',
  username: 'example.page',
}
const r2: R2Config = {
  accountId: 'testaccount', accessKeyId: 'test-access-key-id', secretAccessKey: 'test-secret-access-key',
  publicBucket: 'media', privateBucket: 'queue', publicUrl: 'https://media.example.org',
}

const day2 = { at: '2026-12-12T09:00:00.000Z', age_days: 2.03, metrics: { views: 410, reach: 300, saved: 0, shares: 4, likes: 21, comments: 2, total_interactions: 27, follows: null, profile_visits: 5 } }
const day7 = { at: '2026-12-17T09:00:00.000Z', age_days: 7.03, metrics: { views: 900, reach: 640, saved: 12, shares: 9, likes: 50, comments: 3, total_interactions: 74, follows: 1, profile_visits: 11 } }
const readingsFile = (readings: Record<string, unknown>) =>
  JSON.stringify({ version: 1, id: '17900000001', format: 'carousel', published: '2026-12-10T08:15:00+00:00', readings })

let root: string
let contentDir: string
let server: Server
let baseUrl: string
let s3: FakeS3

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}
const insightsPath = () => join(contentDir, carouselCf, 'insights.json')
const insights = async () => JSON.parse(await readFile(insightsPath(), 'utf8'))

async function start() {
  const fetch = async () => new Response(JSON.stringify({ data: [carousel] }))
  const calendar = createProfileCalendar(
    { project: { contentDir }, timeZone: 'UTC', r2 },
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

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-collected-readings-'))
  contentDir = join(root, 'content')
  s3 = fakeS3()
  await write(
    join(contentDir, carouselCf, 'publication.json'),
    JSON.stringify({ url: carousel.permalink, date: '2026-12-10', account: 'example.page', formats: ['carousel'] }),
  )
})

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

describe('Studio brings the collected readings into insights.json', () => {
  it('puts the readings of a recorded carousel under its format and checkpoint, beside its id, permalink, published and hook', async () => {
    s3.put(READINGS, readingsFile({ '2': day2, '7': day7 }))
    await start()

    await loadCalendar()

    expect(await insights()).toEqual({
      carousel: {
        id: '17900000001',
        permalink: 'https://www.instagram.com/p/BITTER/',
        published: '2026-12-10T08:15:00+00:00',
        hook: 'The bitter lesson, drawn freehand.',
        readings: { '2': day2, '7': day7 },
      },
    })
  })
  it('never replaces a reading written by hand, and adds only the days the entry lacks', async () => {
    const manual = { at: '2026-12-17T20:00:00Z', age_days: 7.49, metrics: { views: 1000, reach: 700, saved: 15, shares: 10 } }
    await write(
      insightsPath(),
      JSON.stringify({ carousel: { id: '17900000001', permalink: carousel.permalink, published: '2026-12-10T09:15:00+01:00', readings: { '7': manual } } }),
    )
    s3.put(READINGS, readingsFile({ '2': day2, '7': day7 }))
    await start()

    await loadCalendar()

    const { carousel: entry } = await insights()
    expect(entry.readings).toEqual({ '2': day2, '7': manual })
    expect(entry.published).toBe('2026-12-10T09:15:00+01:00')
  })

  it('leaves insights.json byte for byte unchanged on a second sync', async () => {
    s3.put(READINGS, readingsFile({ '2': day2, '7': day7 }))
    await start()
    await loadCalendar()
    const first = await readFile(insightsPath(), 'utf8')

    await loadCalendar()

    expect(await readFile(insightsPath(), 'utf8')).toBe(first)
  })

  it('adds a later checkpoint at the next sync, after the earlier one', async () => {
    s3.put(READINGS, readingsFile({ '2': day2 }))
    await start()
    await loadCalendar()

    s3.put(READINGS, readingsFile({ '2': day2, '7': day7 }))
    await loadCalendar()

    expect((await insights()).carousel.readings).toEqual({ '2': day2, '7': day7 })
  })

  it('changes nothing while the collector has no readings for the media', async () => {
    await start()

    const data = await loadCalendar()

    expect((await insights()).carousel.readings).toEqual({})
    expect(data.problems ?? []).toEqual([])
  })

  it('shows a refused readings file as a problem of the calendar and leaves insights.json readable', async () => {
    s3.put(READINGS, JSON.stringify({ version: 1, id: '17900000001', format: 'carousel', published: '2026-12-10T08:15:00+00:00', readings: { '0': day2 } }))
    await start()

    const data = await loadCalendar()

    expect((await insights()).carousel.readings).toEqual({})
    expect(data.problems).toEqual([
      expect.objectContaining({ source: 'analytics', path: 'queue/analytics/readings/17900000001.json', message: expect.stringContaining('refused') }),
    ])
  })

  it('shows a failed read as a problem without credentials, and merges at the next load', async () => {
    s3.put(READINGS, readingsFile({ '2': day2 }))
    s3.failNext('GET', READINGS, 403)
    await start()

    const failed = await loadCalendar()

    expect(failed.problems).toEqual([expect.objectContaining({ source: 'analytics', path: 'queue/analytics/readings/17900000001.json', message: expect.stringContaining('403') })])
    expect(JSON.stringify(failed)).not.toMatch(/test-secret-access-key|test-access-key-id|secret-token-123/)
    await loadCalendar()
    expect((await insights()).carousel.readings).toEqual({ '2': day2 })
  })

  it('merges nothing into a post whose other format is not found, and shows it in Needs attention', async () => {
    const kept = JSON.stringify({ carousel: { id: '17900000001', permalink: carousel.permalink, published: '2026-12-10T08:15:00+00:00', readings: {} } })
    await write(insightsPath(), kept)
    await write(
      join(contentDir, carouselCf, 'publication.json'),
      JSON.stringify({ url: carousel.permalink, date: '2026-12-10', account: 'example.page', formats: ['carousel', 'reel'] }),
    )
    s3.put(READINGS, readingsFile({ '2': day2 }))
    await start()

    const data = await loadCalendar()

    expect(await readFile(insightsPath(), 'utf8')).toBe(kept)
    expect((data.attention ?? []).filter((item) => item.kind === 'media-unresolved').map((item) => item.post)).toEqual([`${carouselCf}#reel`])
  })
})
