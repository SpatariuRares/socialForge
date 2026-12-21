import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OpenedStore } from '../server/credentials/store'
import { composePublishing } from '../server/publishing/compose'
import { startStudio, type StartedStudio } from '../server/studio'
import { readFollow } from '../../../contracts/analytics/follow'
import { fakeS3, type FakeS3 } from './fakeS3'

const FOLLOW = 'queue/analytics/follow.json'
const post = 'published/2026-12-20-bitter-lesson'
const media = {
  id: '17900000001',
  timestamp: '2026-12-20T08:15:00+0000',
  media_type: 'CAROUSEL_ALBUM',
  media_product_type: 'FEED',
  permalink: 'https://www.instagram.com/p/BITTER/',
  caption: 'The bitter lesson, drawn freehand.',
  username: 'example.page',
}
const tokenJson = JSON.stringify({ version: 1, token: 'IGAAtest-private-token-0123456789', refreshed_at: '2026-12-01T00:00:00Z', expires_at: '2027-01-30T00:00:00Z' })

let root: string
let s3: FakeS3
let studio: StartedStudio | undefined
const openStore = async (): Promise<OpenedStore> => ({ available: false, name: 'Test store', reason: 'not in tests' })

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'studio-reading-schedule-')))
  s3 = fakeS3()
  await mkdir(join(root, 'page/content', post), { recursive: true })
  await writeFile(join(root, 'page/content', post, 'publication.json'), JSON.stringify({ url: media.permalink, date: '2026-12-20', account: 'example.page', formats: ['carousel'] }))
})
afterEach(async () => {
  await stop()
  await rm(root, { recursive: true, force: true })
})

async function listen(env: NodeJS.ProcessEnv) {
  studio = await startStudio({ env, cwd: root, staticDir: root, openStore, home: root, r2: { fetch: s3.fetch } })
  await new Promise<void>((resolve) => studio!.server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(studio.server.address() as AddressInfo).port}`
  return async (path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: response.status, body: await response.json() }
  }
}
async function stop() {
  if (studio) await new Promise<void>((resolve) => studio!.server.close(() => resolve()))
  studio = undefined
}

const queue = { accountId: '0123456789abcdef0123456789abcdef', privateBucket: 'queue', publicBucket: 'media', publicUrl: 'https://media.example.org' }
const profile = (extra: Record<string, unknown> = {}) => ({
  handle: 'spat.i00',
  timeZone: 'Europe/Rome',
  project: join(root, 'page'),
  folders: { content: join(root, 'page/content') },
  ...extra,
})
const appData = () => ({ STUDIO_APP_DATA: join(root, 'app-data') })
const sessionKeys = { STUDIO_R2_ACCESS_KEY_ID_SPAT_I00: 'test-access-key-id', STUDIO_R2_SECRET_ACCESS_KEY_SPAT_I00: 'test-secret-access-key' }
const scheduleLine = (lines: string[]) => lines.filter((line) => line.startsWith('Insights read at'))

describe('the reading schedule of a profile set up in Studio', () => {
  it('is saved with the profile, kept across a restart, and given to the Insights collector', async () => {
    const call = await listen({ ...appData(), ...sessionKeys })

    const saved = await call('/api/setup/profiles', profile({ queue, readingSchedule: '1-3-7' }))
    expect(saved.status).toBe(200)
    expect(saved.body.profiles[0].readingSchedule).toBe('1-3-7')
    expect(JSON.parse(await readFile(join(root, 'app-data/profiles.json'), 'utf8')).profiles[0].readingSchedule).toBe('1-3-7')
    expect(scheduleLine(studio!.describe()[0]!.lines)).toEqual(['Insights read at 24 hours, 72 hours and 7 days (queue/analytics/follow.json)'])

    await stop()
    const again = await listen({ ...appData(), ...sessionKeys })
    expect((await again('/api/setup')).body.profiles[0].readingSchedule).toBe('1-3-7')
    expect(scheduleLine(studio!.describe()[0]!.lines)).toEqual(['Insights read at 24 hours, 72 hours and 7 days (queue/analytics/follow.json)'])
  })

  it('is 2, 7 and 28 days for a profile saved without one', async () => {
    await mkdir(join(root, 'app-data'), { recursive: true })
    await writeFile(join(root, 'app-data/profiles.json'), JSON.stringify({ version: 1, profiles: [{ id: 'spat-i00', ...profile({ queue }) }] }))
    const call = await listen({ ...appData(), ...sessionKeys })

    expect((await call('/api/setup')).body.profiles[0].readingSchedule).toBe('2-7-28')
    expect(scheduleLine(studio!.describe()[0]!.lines)).toEqual(['Insights read at 2, 7 and 28 days (queue/analytics/follow.json)'])
  })

  it('can be switched back and forth', async () => {
    const call = await listen({ ...appData(), ...sessionKeys })
    await call('/api/setup/profiles', profile({ queue, readingSchedule: '1-3-7' }))

    const back = await call('/api/setup/profiles/spat-i00', profile({ queue, readingSchedule: '2-7-28' }))

    expect(back.body.profiles[0].readingSchedule).toBe('2-7-28')
    expect(scheduleLine(studio!.describe()[0]!.lines)).toEqual(['Insights read at 2, 7 and 28 days (queue/analytics/follow.json)'])
  })

  it('refuses a schedule it does not know, naming the field, and keeps nothing', async () => {
    const call = await listen(appData())

    expect(await call('/api/setup/profiles', profile({ readingSchedule: '1-2-3' }))).toEqual({
      status: 422,
      body: { error: 'Reading schedule: choose 2, 7 and 28 days, or 24 hours, 72 hours and 7 days' },
    })
    expect((await call('/api/setup')).body.profiles).toEqual([])
  })
})

describe('the follow list carries the reading schedule', () => {
  const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
    STUDIO_CONTENT: join(root, 'page/content'),
    STUDIO_TIMEZONE: 'UTC',
    STUDIO_R2_ACCOUNT_ID: 'testaccount',
    STUDIO_R2_ACCESS_KEY_ID: 'test-access-key-id',
    STUDIO_R2_SECRET_ACCESS_KEY: 'test-secret-access-key',
    STUDIO_R2_PUBLIC_BUCKET: 'media',
    STUDIO_R2_PRIVATE_BUCKET: 'queue',
    STUDIO_R2_PUBLIC_URL: 'https://media.example.org',
    ...extra,
  })
  const load = async (settings: NodeJS.ProcessEnv) => {
    const { options } = await composePublishing(settings, root, '/api', { fetch: s3.fetch }, { fetch: async () => Response.json({ data: [media] }) })
    return options.loadCalendar!()
  }
  const followed = [{ post, format: 'carousel', id: '17900000001', published: '2026-12-20T08:15:00+00:00' }]

  beforeEach(() => s3.put('queue/token.json', tokenJson))

  it('writes the 24h/72h/7d schedule into analytics/follow.json', async () => {
    await load(env({ STUDIO_READING_SCHEDULE: '1-3-7' }))

    expect(readFollow(s3.text(FOLLOW)!)).toEqual({ ok: true, schedule: '1-3-7', posts: followed, skipped: [] })
    expect(JSON.parse(s3.text(FOLLOW)!).schedule).toBe('1-3-7')
  })

  it('leaves the default 2/7/28 out of the file, as a list written before schedules', async () => {
    await load(env())

    expect(JSON.parse(s3.text(FOLLOW)!)).toEqual({ version: 1, posts: followed })
  })

  it('rewrites the list at the version it read when the schedule changes', async () => {
    await load(env())
    const { etag } = s3.object(FOLLOW)!

    await load(env({ STUDIO_READING_SCHEDULE: '1-3-7' }))

    const puts = s3.requests.filter((request) => request.method === 'PUT' && `${request.bucket}/${request.key}` === FOLLOW)
    expect(puts.at(-1)!.headers['if-match']).toBe(etag)
    expect(JSON.parse(s3.text(FOLLOW)!).schedule).toBe('1-3-7')
  })

  it('refuses a schedule setting it does not know', async () => {
    await expect(composePublishing(env({ STUDIO_READING_SCHEDULE: 'weekly' }), root)).rejects.toThrow('STUDIO_READING_SCHEDULE: "weekly" is neither 2-7-28 nor 1-3-7')
  })
})
