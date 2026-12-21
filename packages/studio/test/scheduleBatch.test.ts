import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { createScheduler, type Scheduler } from '../server/publishing/scheduling'
import { localQueueStore } from '../server/publishing/scheduling/localStore'
import type { QueueStore } from '../server/publishing/scheduling/store'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import { calendarId } from '../shared/postIdentity'

const now = new Date('2027-03-01T10:00:00Z')
const harbour = calendarId('approved/2027-03-05-harbour-lights', 'carousel')
const docks = calendarId('approved/2027-03-05-quiet-docks', 'carousel')
const ferry = calendarId('approved/2027-03-06-ferry-crossing', 'carousel')

let root: string
let contentDir: string
let rendersDir: string
let queueDir: string

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

async function carouselPost(folder: string, name: string, caption = `${name} at dusk.`) {
  await write(join(contentDir, `approved/${folder}/copy.json`), JSON.stringify({ name, formats: ['carousel'], caption }))
  const slug = folder.slice(11)
  await write(join(rendersDir, `${slug}/post-1.jpg`), `${slug} one`)
  await write(join(rendersDir, `${slug}/post-2.jpg`), `${slug} two`)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-batch-'))
  contentDir = join(root, 'content')
  rendersDir = join(root, 'renders')
  queueDir = join(root, 'queue')
  await carouselPost('2027-03-05-harbour-lights', 'Harbour lights')
  await carouselPost('2027-03-05-quiet-docks', 'Quiet docks')
  await carouselPost('2027-03-06-ferry-crossing', 'Ferry crossing')
  await write(join(queueDir, 'manifest.json'), '{ "version": 1, "items": [] }\n')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const manifest = async () => JSON.parse(await readFile(join(queueDir, 'manifest.json'), 'utf8'))
const loadCalendar = () => createProfileCalendar({ project: { contentDir }, queue: { dir: queueDir } }).forScheduling

/** The local store, counting its manifest writes that add items. */
function countingStore(): { store: QueueStore; adds: () => number } {
  const store = localQueueStore(queueDir)
  let adds = 0
  return {
    store: {
      ...store,
      async addItem(...args) {
        adds++
        return store.addItem(...args)
      },
      async addItems(...args) {
        adds++
        return store.addItems(...args)
      },
    },
    adds: () => adds,
  }
}

function schedulerWith(store: QueueStore, timeZone = 'Europe/Rome', clock = () => now): Scheduler {
  return createScheduler({
    store,
    loadCalendar: loadCalendar(),
    files: { contentDir, rendersDir },
    config: { times: ['12:30', '18:30'], spacingMinutes: 120, timeZone },
    now: clock,
  })
}

describe('publishing a batch of posts', () => {
  it('previews the first free slot of each post on its own day, counting the batch\'s own picks as taken, and writes nothing', async () => {
    const scheduler = schedulerWith(localQueueStore(queueDir))

    const plan = await scheduler.previewBatch([harbour, docks, ferry])

    expect(plan.entries).toEqual([
      { post: harbour, name: 'Harbour lights', at: '2027-03-05T12:30:00+01:00', problems: [], warnings: [] },
      { post: docks, name: 'Quiet docks', at: '2027-03-05T18:30:00+01:00', problems: [], warnings: [] },
      { post: ferry, name: 'Ferry crossing', at: '2027-03-06T12:30:00+01:00', problems: [], warnings: [] },
    ])
    expect((await manifest()).items).toEqual([])
  })

  it('gives a post no slot when its day has none left, and says why', async () => {
    await carouselPost('2027-03-05-third-pier', 'Third pier')
    const scheduler = schedulerWith(localQueueStore(queueDir))

    const plan = await scheduler.previewBatch([harbour, docks, calendarId('approved/2027-03-05-third-pier', 'carousel')])

    expect(plan.entries[2]).toEqual({
      post: calendarId('approved/2027-03-05-third-pier', 'carousel'),
      name: 'Third pier',
      problems: ['No free slot on its day: open the post to pick one.'],
      warnings: [],
    })
  })

  it('previews the checks of each post: a post they block gets no slot and leaves the slot to the next one', async () => {
    await carouselPost('2027-03-05-harbour-lights', 'Harbour lights', ' ')
    const scheduler = schedulerWith(localQueueStore(queueDir))

    const plan = await scheduler.previewBatch([harbour, docks])

    expect(plan.entries).toEqual([
      { post: harbour, name: 'Harbour lights', problems: ['The caption is empty.'], warnings: [] },
      { post: docks, name: 'Quiet docks', at: '2027-03-05T12:30:00+01:00', problems: [], warnings: [] },
    ])
  })

  it('queues the batch at the previewed slots in one manifest write, with each post\'s publishing options', async () => {
    const { store, adds } = countingStore()
    const scheduler = schedulerWith(store)
    const plan = await scheduler.previewBatch([harbour, docks])

    const outcome = await scheduler.scheduleBatch(
      [{ post: harbour, at: plan.entries[0].at!, options: { alt_text: ['Harbour at dusk', null] } }, { post: docks, at: plan.entries[1].at! }],
      plan.revision,
    )

    expect(outcome).toMatchObject({ status: 'scheduled' })
    expect(adds()).toBe(1)
    const items = (await manifest()).items
    expect(items.map((item: { id: string; at: string; options?: unknown }) => [item.id, item.at, item.options])).toEqual([
      ['2027-03-05-harbour-lights-carousel', '2027-03-05T12:30:00+01:00', { alt_text: ['Harbour at dusk', null] }],
      ['2027-03-05-quiet-docks-carousel', '2027-03-05T18:30:00+01:00', undefined],
    ])
    const calendar = await loadCalendar()()
    expect(calendar.posts.filter((post) => post.state === 'queued').map((post) => [post.cf, post.date, post.time])).toEqual([
      ['approved/2027-03-05-harbour-lights', '2027-03-05', '12:30'],
      ['approved/2027-03-05-quiet-docks', '2027-03-05', '18:30'],
    ])
  })

  it('queues nothing when one post of the batch is refused, and names it', async () => {
    const scheduler = schedulerWith(localQueueStore(queueDir))
    const plan = await scheduler.previewBatch([harbour, docks])
    await carouselPost('2027-03-05-quiet-docks', 'Quiet docks', ' ')

    const outcome = await scheduler.scheduleBatch(plan.entries.map((entry) => ({ post: entry.post, at: entry.at! })), plan.revision)

    expect(outcome).toMatchObject({ status: 'refused', problems: ['Quiet docks: The caption is empty.'] })
    expect((await manifest()).items).toEqual([])
    expect(await readFile(join(queueDir, 'manifest.json'), 'utf8')).toBe('{ "version": 1, "items": [] }\n')
  })

  it('queues nothing when the queue changed since the preview', async () => {
    const scheduler = schedulerWith(localQueueStore(queueDir))
    const plan = await scheduler.previewBatch([harbour, docks])
    await scheduler.schedule(ferry, '2027-03-06T12:30:00+01:00')

    const outcome = await scheduler.scheduleBatch(plan.entries.map((entry) => ({ post: entry.post, at: entry.at! })), plan.revision)

    expect(outcome).toMatchObject({ status: 'refused', problems: ['The queue changed since the preview: preview the batch again.'] })
    expect((await manifest()).items.map((item: { id: string }) => item.id)).toEqual(['2027-03-06-ferry-crossing-carousel'])
  })
})

describe('confirming a batch at the previewed slots', () => {
  it('queues nothing when the plan made again gives a post another slot than the preview showed', async () => {
    const scheduler = schedulerWith(localQueueStore(queueDir))
    const plan = await scheduler.previewBatch([harbour, docks])
    const before = await readFile(join(queueDir, 'manifest.json'), 'utf8')

    // Docks alone gets 12:30 now: the preview showed it at 18:30.
    const outcome = await scheduler.scheduleBatch([{ post: docks, at: plan.entries[1].at! }], plan.revision)

    expect(outcome).toMatchObject({
      status: 'refused',
      problems: ['Quiet docks: the preview showed it at 2027-03-05T18:30:00+01:00, the plan now gives 2027-03-05T12:30:00+01:00: preview the batch again.'],
    })
    expect(await readFile(join(queueDir, 'manifest.json'), 'utf8')).toBe(before)
  })

  it('queues nothing when a previewed slot is now in the past', async () => {
    let clock = now
    const scheduler = schedulerWith(localQueueStore(queueDir), 'Europe/Rome', () => clock)
    const plan = await scheduler.previewBatch([harbour, docks])
    const before = await readFile(join(queueDir, 'manifest.json'), 'utf8')
    clock = new Date('2027-03-05T12:00:00Z')

    const outcome = await scheduler.scheduleBatch(
      plan.entries.map((entry) => ({ post: entry.post, at: entry.at! })),
      plan.revision,
    )

    expect(outcome).toMatchObject({
      status: 'refused',
      problems: ['Harbour lights: the slot the preview showed, 2027-03-05T12:30:00+01:00, is in the past: preview the batch again.'],
    })
    expect(await readFile(join(queueDir, 'manifest.json'), 'utf8')).toBe(before)
  })
})

describe('moving a queued item to a day', () => {
  it('keeps its time and writes it with the profile time zone\'s offset on the new day', async () => {
    const scheduler = schedulerWith(localQueueStore(queueDir), 'America/New_York')
    const scheduled = await scheduler.schedule(harbour, '2027-03-05T18:30:00-05:00')
    if (scheduled.status !== 'scheduled') throw new Error(scheduled.problems.join(' '))

    // New York moves to summer time on 14 March 2027.
    const outcome = await scheduler.moveToDay(scheduled.item.id, '2027-03-15')

    expect(outcome).toMatchObject({ status: 'moved', problems: [] })
    expect((await manifest()).items.map((item: { id: string; at: string }) => [item.id, item.at])).toEqual([
      [scheduled.item.id, '2027-03-15T18:30:00-04:00'],
    ])
  })

  it('keeps the time of an item written at another offset as the profile\'s time zone reads it', async () => {
    const scheduler = schedulerWith(localQueueStore(queueDir), 'Europe/Rome')
    // 17:30 UTC is 18:30 in Rome.
    const scheduled = await scheduler.schedule(harbour, '2027-03-05T17:30:00Z')
    if (scheduled.status !== 'scheduled') throw new Error(scheduled.problems.join(' '))

    const outcome = await scheduler.moveToDay(scheduled.item.id, '2027-03-08')

    expect(outcome).toMatchObject({ status: 'moved', problems: [] })
    expect((await manifest()).items.map((item: { at: string }) => item.at)).toEqual(['2027-03-08T18:30:00+01:00'])
  })

  it('refuses a day that is not a calendar day', async () => {
    const scheduler = schedulerWith(localQueueStore(queueDir))
    const scheduled = await scheduler.schedule(harbour, '2027-03-05T18:30:00+01:00')
    if (scheduled.status !== 'scheduled') throw new Error(scheduled.problems.join(' '))

    expect(await scheduler.moveToDay(scheduled.item.id, '2027-02-30')).toMatchObject({ status: 'refused', problems: ['The day is not a YYYY-MM-DD calendar day.'] })
  })
})

describe('the batch and day routes', () => {
  let server: Server | undefined
  let base: string

  beforeEach(async () => {
    // The routes refuse what the page's calendar does not offer, as compose.ts wires them.
    const display = createProfileCalendar({ project: { contentDir }, queue: { dir: queueDir }, candidates: { rendersDir }, scheduling: { times: ['12:30', '18:30'] } })
    server = createStudioServer({ staticDir: root, loadCalendar: display.forDisplay, scheduler: schedulerWith(localQueueStore(queueDir)) })
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
    server = undefined
  })

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

  it('previews with POST /api/schedule/batch/preview and queues with POST /api/schedule/batch', async () => {
    const preview = await post('/api/schedule/batch/preview', { posts: [harbour, docks] })
    expect(preview.status).toBe(200)
    const plan = await preview.json()
    expect(plan.entries.map((entry: { at?: string }) => entry.at)).toEqual(['2027-03-05T12:30:00+01:00', '2027-03-05T18:30:00+01:00'])

    const confirmed = plan.entries.map((entry: { post: string; at: string }) => ({ post: entry.post, at: entry.at }))
    const queued = await post('/api/schedule/batch', { posts: confirmed, revision: plan.revision })
    expect(queued.status).toBe(200)
    expect((await manifest()).items).toHaveLength(2)

    const again = await post('/api/schedule/batch', { posts: confirmed.slice(0, 1), revision: plan.revision })
    expect(again.status).toBe(422)
  })

  it('refuses a batch without a list of posts or a revision', async () => {
    expect((await post('/api/schedule/batch/preview', { posts: 'all' })).status).toBe(400)
    expect((await post('/api/schedule/batch', { posts: [{ post: harbour, at: '2027-03-05T12:30:00+01:00' }] })).status).toBe(400)
    expect((await post('/api/schedule/batch', { posts: [{ post: harbour }], revision: null })).status).toBe(400)
  })

  it('takes a day and a time instead of an ISO moment, and a day alone to move a queued item', async () => {
    const checked = await (await post('/api/schedule/check', { post: harbour, day: '2027-03-05', time: '18:30' })).json()
    expect(checked).toEqual({ problems: [], warnings: [] })
    const scheduled = await post('/api/schedule', { post: harbour, day: '2027-03-05', time: '18:30' })
    expect(scheduled.status).toBe(200)
    const { item } = await scheduled.json()
    expect(item.at).toBe('2027-03-05T18:30:00+01:00')

    expect((await post('/api/schedule/move', { item: item.id, day: '2027-03-08', time: '12:30' })).status).toBe(200)
    expect((await manifest()).items[0].at).toBe('2027-03-08T12:30:00+01:00')
    expect((await post('/api/schedule/move', { item: item.id, day: '2027-03-09' })).status).toBe(200)
    expect((await manifest()).items[0].at).toBe('2027-03-09T12:30:00+01:00')
  })

  it('answers the batch routes only to Studio\'s own page', async () => {
    const refused = await post('/api/schedule/batch/preview', { posts: [harbour] }, { origin: 'http://evil.example' })
    expect(refused.status).toBe(403)
  })
})
