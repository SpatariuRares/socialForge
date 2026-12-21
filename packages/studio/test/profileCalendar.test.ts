import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import type { R2Config } from '../server/publishing/scheduling/r2Store'
import { fakeS3 } from './fakeS3'
import { queueContractDir } from './queueContract'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

/** A stub of the Instagram Graph API answering one page of media, counting its calls. */
function instagramStub(media: object[]) {
  let calls = 0
  const fetch = async () => {
    calls += 1
    return new Response(JSON.stringify({ data: media }), { status: 200 })
  }
  return { fetch, calls: () => calls }
}
const offPlanReel = { id: '1001', timestamp: '2026-12-18T17:30:00+0000', media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/EXAMPLE_2/' }
const r2: R2Config = {
  accountId: 'testaccount', accessKeyId: 'test-access-key-id', secretAccessKey: 'test-secret-access-key',
  publicBucket: 'media', privateBucket: 'queue', publicUrl: 'https://media.example.org',
}

let scratch: string
const path = (...parts: string[]) => join(scratch, ...parts)
const today = () => '2026-12-19'

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-profile-calendar-'))
  await mkdir(path('content/approved/orbit'), { recursive: true })
  await writeFile(path('content/approved/orbit/copy.json'), '{"formats":["carousel"],"hook":"Orbit"}')
  await mkdir(path('planned/2026-12-20-orbit'), { recursive: true })
})
afterEach(() => rm(scratch, { recursive: true, force: true }))

const profile = () => ({
  project: { contentDir: path('content') },
  datedFolders: [{ dir: path('planned'), kind: 'carousel' as const, label: 'carousels/planned' }],
  today,
})

describe('the profile calendar', () => {
  it('shows each placed post with its details, readiness and the signals, in production order', async () => {
    const calendar = createProfileCalendar(profile())
    const data = await calendar.forDisplay()
    expect(data.posts).toMatchObject([{ id: calendarId('carousels/planned/2026-12-20-orbit', 'carousel'), date: '2026-12-20', readiness: 'approved', hook: 'Orbit' }])
    expect(data.signals).toBeDefined()
    expect(data.attention).toBeDefined()
  })

  it('gives the scheduler the placed posts with their readiness, without the page-only steps', async () => {
    const calendar = createProfileCalendar({ ...profile(), project: { contentDir: path('content') }, scheduling: { times: ['18:30'] }, recording: true })
    const data = await calendar.forScheduling()
    expect(data.posts).toMatchObject([{ id: calendarId('carousels/planned/2026-12-20-orbit', 'carousel'), readiness: 'approved' }])
    expect(data.posts[0].hook).toBeUndefined()
    expect(data.signals).toBeUndefined()
    expect(data.scheduling).toBeUndefined()
    expect(data.recording).toBeUndefined()
    expect(await calendar.forDisplay()).toMatchObject({ scheduling: { times: ['18:30'] }, recording: true })
  })

  it('places the Instagram media before the signals, so an off-plan reel counts for both views', async () => {
    const instagram = instagramStub([offPlanReel])
    const calendar = createProfileCalendar({ ...profile(), timeZone: 'UTC' }, { instagram: { token: 'secret', fetch: instagram.fetch } })
    expect((await calendar.forScheduling()).posts).toEqual(expect.arrayContaining([expect.objectContaining({ id: calendarId('instagram/1001', 'reel'), offPlan: true })]))
    const data = await calendar.forDisplay()
    expect(data.posts).toEqual(expect.arrayContaining([expect.objectContaining({ id: calendarId('instagram/1001', 'reel'), offPlan: true })]))
    expect(data).toMatchObject({ timeZone: 'UTC', instagramRefreshMs: expect.any(Number) })
    // The media are read once and kept, for both views and the recorder.
    expect(instagram.calls()).toBe(1)
    expect(await calendar.instagram?.()).toHaveLength(1)
    expect(instagram.calls()).toBe(1)
  })

  it('reads the queue on R2 instead of the local folder when both are set', async () => {
    const s3 = fakeS3()
    s3.put('queue/manifest.json', await readFile(join(queueContractDir, 'examples/valid/manifest.json'), 'utf8'))
    const calendar = createProfileCalendar({ ...profile(), r2, queue: { dir: path('missing-queue') } }, { r2: { fetch: s3.fetch } })
    const data = await calendar.forDisplay()
    expect(data.posts).toEqual(expect.arrayContaining([expect.objectContaining({ id: queueCalendarId('2027-01-13-river-ferry-post'), state: 'queued' })]))
    expect(data.problems ?? []).toEqual([])
  })

  it('builds everything per profile: two profiles share no source and no Instagram cache', async () => {
    await mkdir(path('other/content/approved/2026-12-22-comet'), { recursive: true })
    await writeFile(path('other/content/approved/2026-12-22-comet/copy.json'), '{"formats":["reel"]}')
    const instagram = instagramStub([offPlanReel])
    const first = createProfileCalendar(profile(), { instagram: { token: 'one', fetch: instagram.fetch } })
    const second = createProfileCalendar({ project: { contentDir: path('other/content') }, today }, { instagram: { token: 'two', fetch: instagram.fetch } })
    const [one, two] = await Promise.all([first.forDisplay(), second.forDisplay()])
    expect(one.posts.filter((post) => !post.offPlan).map((post) => post.name)).toEqual(['orbit'])
    expect(two.posts.filter((post) => !post.offPlan).map((post) => post.cf)).toEqual(['approved/2026-12-22-comet'])
    expect(instagram.calls()).toBe(2)
  })
})
