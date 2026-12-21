// A recorded carousel from Studio's media resolution to the analytics report:
// Studio writes the follow list, the collector (packages/analytics/worker)
// reads a simulated Insights API into the private bucket, Studio merges the
// readings into insights.json, and `forge-analytics report 7 --json` reads them.
// The analytics modules are loaded by URL: their own tsconfigs type them.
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
import { fakeS3, type FakeS3 } from './fakeS3'

interface Bucket {
  get(key: string): Promise<{ text(): Promise<string> } | null>
  put(key: string, value: string): Promise<unknown>
}
type Collector = { scheduled(controller: unknown, env: Record<string, unknown>, ctx: unknown): Promise<void> }
type Simulated = (options: {
  values: Record<string, Record<string, number>>
  answer?: (call: { token: string | null }) => { status: number; body: unknown } | undefined
}) => { fetch: typeof fetch; calls: { token: string | null }[] }
type Main = (argv: string[], io: { stdout(text: string): void; stderr(text: string): void }) => number

const analytics = (path: string) => new URL(`../../analytics/${path}`, import.meta.url).href
const { createCollector } = (await import(/* @vite-ignore */ analytics('worker/src/index.ts'))) as { createCollector(deps: { fetch: typeof fetch }): Collector }
const { simulatedInsights } = (await import(/* @vite-ignore */ analytics('worker/test/support.ts'))) as { simulatedInsights: Simulated }
const { main } = (await import(/* @vite-ignore */ analytics('src/cli.ts'))) as { main: Main }

const post = '2026-12-10-bitter-lesson'
const carouselCf = `published/${post}`
const TOKEN = 'IGexample-end-to-end-token-not-real'

const carousel: InstagramMedia & { username: string } = {
  id: '17900000001',
  timestamp: '2026-12-10T08:15:00+0000',
  media_type: 'CAROUSEL_ALBUM',
  media_product_type: 'FEED',
  permalink: 'https://www.instagram.com/p/BITTER/',
  caption: 'The bitter lesson, drawn freehand.',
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

/** The private bucket as the collector's R2 binding sees it, over the same simulated R2 Studio talks to. */
const privateBucket = (): Bucket => ({
  async get(key) {
    const text = s3.text(`queue/${key}`)
    return text === undefined ? null : { text: async () => text }
  },
  async put(key, value) {
    s3.put(`queue/${key}`, value)
    return null
  },
})

async function runCollector(at: string, fetcher: typeof fetch) {
  const original = console.log
  console.log = () => undefined
  try {
    await createCollector({ fetch: fetcher }).scheduled({ scheduledTime: Date.parse(at), cron: '0 * * * *', noRetry() {} }, { QUEUE: privateBucket() }, {})
  } finally {
    console.log = original
  }
}

function report(...args: string[]) {
  let out = ''
  let err = ''
  const code = main(['report', ...args, `--content=${contentDir}`], { stdout: (text) => void (out += text), stderr: (text) => void (err += text) })
  return { code, out, err }
}

async function sync() {
  const response = await fetch(`${baseUrl}/api/calendar`)
  expect(response.status).toBe(200)
  return response.json()
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-insights-end-to-end-'))
  contentDir = join(root, 'content')
  s3 = fakeS3()
  await mkdir(join(contentDir, carouselCf), { recursive: true })
  await writeFile(join(contentDir, carouselCf, 'publication.json'), JSON.stringify({ url: carousel.permalink, date: '2026-12-10', account: 'example.page', formats: ['carousel'] }))
  s3.put('queue/token.json', JSON.stringify({ version: 1, token: TOKEN, refreshed_at: '2026-12-01T00:00:00Z', expires_at: '2027-01-30T00:00:00Z' }))
  const calendar = createProfileCalendar(
    { project: { contentDir }, timeZone: 'UTC', r2 },
    { r2: { fetch: s3.fetch }, instagram: { token: 'secret-token-123', fetch: async () => new Response(JSON.stringify({ data: [carousel] })) } },
  )
  server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

describe('a recorded carousel from the collector to the report', () => {
  it('reports the saved day 7 metrics, and the same again after a second sync', async () => {
    const insights = simulatedInsights({
      values: { '17900000001': { views: 900, reach: 640, saved: 0, shares: 9, likes: 50, comments: 3, total_interactions: 74, follows: 1, profile_visits: 11 } },
    })

    await sync()
    await runCollector('2026-12-17T09:00:00Z', insights.fetch)
    await sync()

    const first = report('7', '--json')
    expect(first.code).toBe(0)
    const { schema_version, checkpoint, rows } = JSON.parse(first.out)
    expect({ schema_version, checkpoint }).toEqual({ schema_version: 1, checkpoint: 7 })
    expect(rows).toEqual([
      expect.objectContaining({
        post, kind: 'carousel', published: '2026-12-10', hour: '08:15', reading: 7, hook: 'The bitter lesson, drawn freehand.',
        views: 900, reach: 640, saved: 0, shares: 9, interactions: 74, follows: 1, profile_visits: 11,
      }),
    ])
    expect(insights.calls.map((call) => call.token)).toEqual([TOKEN])

    const saved = await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')
    await runCollector('2026-12-17T10:00:00Z', insights.fetch)
    await sync()
    expect(await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')).toBe(saved)
    expect(report('7', '--json')).toEqual(first)
  })
})

describe('a permission Instagram refuses, from the collector to Studio', () => {
  it('shows the missing permission without the token, keeps insights.json as it was, and resumes once the permission is granted', async () => {
    let refuse = true
    const insights = simulatedInsights({
      values: { '17900000001': { views: 900 } },
      answer: (call) =>
        refuse ? { status: 403, body: { error: { message: `(#200) Requires instagram_business_manage_insights permission (access_token=${call.token})`, type: 'OAuthException', code: 200 } } } : undefined,
    })
    await sync()
    const before = await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')

    await runCollector('2026-12-17T09:00:00Z', insights.fetch)
    const stopped = await sync()

    expect(stopped.problems).toEqual([
      expect.objectContaining({ source: 'analytics', path: 'queue/analytics/status.json', message: expect.stringMatching(/instagram_business_manage_insights.*What to do: .*log in again/) }),
    ])
    expect(JSON.stringify(stopped)).not.toContain(TOKEN)
    expect(await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')).toBe(before)

    refuse = false
    await runCollector('2026-12-17T10:00:00Z', insights.fetch)
    const resumed = await sync()

    expect(resumed.problems ?? []).toEqual([])
    expect(JSON.parse(await readFile(join(contentDir, carouselCf, 'insights.json'), 'utf8')).carousel.readings['7'].metrics.views).toBe(900)
  })
})
