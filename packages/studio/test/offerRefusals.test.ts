import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { createScheduler, type Scheduler } from '../server/publishing/scheduling'
import { localQueueStore } from '../server/publishing/scheduling/localStore'
import { createPostRecorder } from '../server/publishing/recordPost'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import { calendarId, queueCalendarId } from '../shared/postIdentity'
import type { CalendarPost } from '../shared/calendar'

/**
 * The scheduling and recording routes refuse an action the post does not
 * offer, with the reason its offers give, wired as compose.ts wires them:
 * the page's calendar for the offers, the scheduler's view for the checks.
 */
let root: string
let contentDir: string
let rendersDir: string
let queueDir: string
let server: Server
let baseUrl: string
let scheduler: Scheduler

const now = new Date('2027-03-01T10:00:00Z')
const carousel = calendarId('approved/2027-03-05-harbour-lights', 'carousel')
const draft = calendarId('drafts/2027-03-06-old-mill', 'image')

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-offer-refusals-'))
  contentDir = join(root, 'content')
  rendersDir = join(root, 'renders')
  queueDir = join(root, 'queue')
  await write(
    join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'),
    JSON.stringify({ name: 'Harbour lights', formats: ['carousel'], caption: 'Harbour lights at dusk.' }),
  )
  await write(join(contentDir, 'drafts/2027-03-06-old-mill/copy.json'), JSON.stringify({ name: 'Old mill', formats: ['image'], caption: 'An old mill.' }))
  await write(join(rendersDir, 'harbour-lights/post-1.jpg'), 'slide one')
  await write(join(rendersDir, 'harbour-lights/post-2.jpg'), 'slide two')
  await write(join(rendersDir, 'old-mill/image.jpg'), 'image bytes')
  await write(join(queueDir, 'manifest.json'), '{ "version": 1, "items": [] }\n')

  const project = { contentDir }
  const files = { contentDir, rendersDir }
  const times = ['12:30', '18:30']
  const calendar = createProfileCalendar({
    project, queue: { dir: queueDir }, candidates: { rendersDir }, scheduling: { times }, recording: true, today: () => '2027-03-01',
  })
  scheduler = createScheduler({ store: localQueueStore(queueDir), loadCalendar: calendar.forScheduling, files, config: { times, spacingMinutes: 120 }, now: () => now })
  const recorder = createPostRecorder({ loadCalendar: calendar.forScheduling, files, account: 'example.page' })
  server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay, scheduler, recorder, today: () => '2027-03-01' })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

const post = (path: string, body: unknown) =>
  fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const manifest = async () => readFile(join(queueDir, 'manifest.json'), 'utf8')
const offersOf = async (id: string) =>
  ((await (await fetch(`${baseUrl}/api/calendar`)).json()).posts as CalendarPost[]).find((entry) => entry.id === id)!.offers!

async function queued() {
  const outcome = await scheduler.schedule(carousel, '2027-03-05T18:30:00+01:00')
  if (outcome.status !== 'scheduled') throw new Error(outcome.problems.join(' '))
  return outcome.item
}

async function published(itemId: string) {
  await writeFile(join(queueDir, 'published.json'), JSON.stringify({ version: 1, items: { [itemId]: { media: '1' } } }))
}

describe('the server refuses an action the post does not offer, with the same reason', () => {
  it('refuses to publish a draft with the reason its publish offer gives, and writes nothing', async () => {
    const offer = (await offersOf(draft)).publish
    expect(offer).toEqual({ ok: false, reason: 'Approve it first.' })
    const before = await manifest()

    const response = await post('/api/schedule', { post: draft, at: '2027-03-06T12:30:00Z' })

    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ status: 'refused', problems: ['Approve it first.'], warnings: [] })
    expect(await manifest()).toBe(before)
  })

  it('refuses to unschedule a published item with the reason its unschedule offer gives', async () => {
    const item = await queued()
    await published(item.id)
    const offer = (await offersOf(queueCalendarId(item.id))).unschedule
    expect(offer).toEqual({ ok: false, reason: 'It is already published: it stays in the queue.' })
    const before = await manifest()

    const response = await post('/api/unschedule', { item: item.id })

    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ status: 'refused', problems: ['It is already published: it stays in the queue.'], warnings: [] })
    expect(await manifest()).toBe(before)
  })

  it('refuses to move a published item, to a day or to a moment, with the reason its move offer gives', async () => {
    const item = await queued()
    await published(item.id)
    expect((await offersOf(queueCalendarId(item.id))).move).toEqual({ ok: false, reason: 'It is already published: it stays where it is.' })
    const before = await manifest()

    const toDay = await post('/api/schedule/move', { item: item.id, day: '2027-03-08' })
    const toMoment = await post('/api/schedule/move', { item: item.id, at: '2027-03-08T12:30:00+01:00' })

    for (const response of [toDay, toMoment]) {
      expect(response.status).toBe(422)
      expect(await response.json()).toEqual({ status: 'refused', problems: ['It is already published: it stays where it is.'], warnings: [] })
    }
    expect(await manifest()).toBe(before)
  })

  it('refuses to mark a queued post published with the reason its mark-published offer gives', async () => {
    const item = await queued()
    expect((await offersOf(queueCalendarId(item.id))).markPublished).toEqual({ ok: false, reason: 'It is in the queue: the publisher records it.' })

    const byItem = await post('/api/publication/record', { item: item.id })
    const byPost = await post('/api/publication/post/record', { post: queueCalendarId(item.id), permalink: 'https://www.instagram.com/p/abc/' })

    for (const response of [byItem, byPost]) {
      expect(response.status).toBe(422)
      expect(await response.json()).toEqual({ status: 'refused', problems: ['It is in the queue: the publisher records it.'], warnings: [] })
    }
  })

  it('still lets the scheduler refuse what the calendar cannot see: an item containers.json lists', async () => {
    const item = await queued()
    await writeFile(join(queueDir, 'containers.json'), JSON.stringify({ version: 1, items: { [item.id]: { container: '17900000000000001', created: '2027-03-05T17:00:00.000Z' } } }))

    const response = await post('/api/unschedule', { item: item.id })

    expect(response.status).toBe(422)
    expect((await response.json()).problems).toEqual([
      `Item ${item.id} is being processed by the publisher (containers.json lists its container): it stays in the queue.`,
    ])
  })
})
