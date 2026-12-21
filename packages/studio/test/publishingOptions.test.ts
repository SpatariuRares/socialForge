import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { readQueueCalendar } from '../server/publishing/sources/queue'
import { createScheduler } from '../server/publishing/scheduling'
import { localQueueStore } from '../server/publishing/scheduling/localStore'
import { useQueueExample } from './queueContract'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import { queueCalendarId, calendarId } from '../shared/postIdentity'

let root: string
let contentDir: string
let rendersDir: string
let queueDir: string
let server: Server
let baseUrl: string

const reel = calendarId('approved/2027-03-05-harbour-lights', 'reel')
const carousel = calendarId('approved/2027-03-05-harbour-lights', 'carousel')

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-options-'))
  contentDir = join(root, 'content')
  rendersDir = join(root, 'renders')
  queueDir = join(root, 'queue')
  await write(
    join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'),
    JSON.stringify({ name: 'Harbour lights', formats: ['reel', 'carousel'], caption: 'Harbour lights at dusk.' }),
  )
  await write(join(rendersDir, 'harbour-lights/reel.mp4'), 'reel bytes')
  await write(join(rendersDir, 'harbour-lights/post-1.jpg'), 'slide one')
  await write(join(rendersDir, 'harbour-lights/post-2.mp4'), 'slide two, a video')
  await write(join(queueDir, 'manifest.json'), '{ "version": 1, "items": [] }\n')

  const project = { contentDir }
  // As compose.ts wires them: the scheduler checks its view, the routes refuse what the page's calendar does not offer.
  const calendar = createProfileCalendar({ project, queue: { dir: queueDir }, candidates: { rendersDir }, scheduling: { times: ['12:30', '18:30'] } })
  const loadCalendar = calendar.forScheduling
  const scheduler = createScheduler({
    store: localQueueStore(queueDir),
    loadCalendar,
    files: { contentDir, rendersDir },
    config: { times: ['12:30', '18:30'], spacingMinutes: 120, mediaRoots: [] },
    now: () => new Date('2027-03-01T10:00:00Z'),
  })
  server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay, scheduler })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

const post = (path: string, body: unknown) =>
  fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const manifest = async () => JSON.parse(await readFile(join(queueDir, 'manifest.json'), 'utf8'))
const calendarPost = async (id: string) =>
  ((await (await fetch(`${baseUrl}/api/calendar`)).json()).posts as { id: string }[]).find((entry) => entry.id === id)

describe('the publishing options in the queue contract', () => {
  it('are read with each item of the contract example', async () => {
    await useQueueExample('valid/manifest-options.json', queueDir, 'manifest.json')

    const { posts } = await readQueueCalendar({ dir: queueDir })

    expect(posts.map((entry) => [entry.queueItem, entry.options])).toEqual([
      [
        '2027-01-11-corner-bakery-reel',
        { collaborators: ['harbour.bakers', 'early.loaves'], location_id: '110123456789012', thumb_offset: 1200, share_to_feed: false },
      ],
      [
        '2027-01-11-corner-bakery-post',
        { alt_text: ['A baker sliding loaves into a stone oven.', null], collaborators: ['harbour.bakers'], location_id: '110123456789012' },
      ],
      ['2027-01-13-river-ferry-post', { alt_text: ['The last ferry leaving the pier at dusk.'] }],
    ])
  })

  it('make an item invalid when they are: it is skipped with a warning, the valid one kept', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await useQueueExample('invalid/manifest-invalid-options.json', queueDir, 'manifest.json')

    const { posts } = await readQueueCalendar({ dir: queueDir })

    expect(posts.map((entry) => entry.queueItem)).toEqual(['valid-reel'])
    expect(warn).toHaveBeenCalledTimes(10)
    expect(warn).toHaveBeenCalledWith('Skipping queue item too-many-collaborators: options.collaborators is not a list of 1 to 3 Instagram usernames')
  })

  it('are absent from items queued before them, which stay valid', async () => {
    await useQueueExample('valid/manifest.json', queueDir, 'manifest.json')

    const { posts } = await readQueueCalendar({ dir: queueDir })

    expect(posts).toHaveLength(3)
    expect(posts.every((entry) => !('options' in entry))).toBe(true)
  })
})

describe('scheduling with publishing options', () => {
  it('saves them with the queue item, cleaned up, and shows them on the queued post', async () => {
    const response = await post('/api/schedule', {
      post: carousel,
      at: '2027-03-05T18:30:00+01:00',
      options: {
        alt_text: ['  Harbour lights from the pier. ', 'A video slide has none.'],
        collaborators: ['@harbour.bakers', ' ', 'early.loaves '],
        location_id: ' 110123456789012 ',
      },
    })

    expect(response.status).toBe(200)
    const [item] = (await manifest()).items
    // The second slide is a video: Meta takes no alt text for it.
    expect(item.options).toEqual({
      alt_text: ['Harbour lights from the pier.', null],
      collaborators: ['harbour.bakers', 'early.loaves'],
      location_id: '110123456789012',
    })
    expect(await calendarPost(queueCalendarId(item.id))).toMatchObject({ options: item.options })
  })

  it("gives a reel the cover frame of ReelForge's handoff.json when the request names none", async () => {
    await write(join(rendersDir, 'harbour-lights/handoff.json'), JSON.stringify({ handoff_version: 1, reel: { cover_ms: 1500 } }))

    await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00+01:00', options: { share_to_feed: false } })

    expect((await manifest()).items[0].options).toEqual({ thumb_offset: 1500, share_to_feed: false })
  })

  it('keeps a cover frame the request names over the one of handoff.json', async () => {
    await write(join(rendersDir, 'harbour-lights/handoff.json'), JSON.stringify({ handoff_version: 1, reel: { cover_ms: 1500 } }))

    await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00+01:00', options: { thumb_offset: 0 } })

    expect((await manifest()).items[0].options).toEqual({ thumb_offset: 0 })
  })

  it('writes no options when there are none, as before', async () => {
    const response = await post('/api/schedule', { post: carousel, at: '2027-03-05T18:30:00+01:00' })

    expect(response.status).toBe(200)
    expect((await manifest()).items[0]).not.toHaveProperty('options')
  })

  it.each([
    [{ collaborators: ['a.one', 'b.two', 'c.three', 'd.four'] }, 'options.collaborators is not a list of 1 to 3 Instagram usernames'],
    [{ location_id: 'Harbour, Genoa' }, 'options.location_id is not a numeric id'],
    [{ alt_text: ['A reel has none.'] }, 'options.alt_text is for posts only'],
    [{ thumb_offset: -5 }, 'options.thumb_offset is not a whole number of milliseconds'],
    ['everything', 'options is not an object'],
  ])('refuses options that are not valid, %j, and writes nothing', async (options, problem) => {
    const response = await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00+01:00', options })

    expect(response.status).toBe(422)
    expect((await response.json()).problems).toEqual([`The publishing options are not valid: ${problem}.`])
    expect(await manifest()).toEqual({ version: 1, items: [] })
  })

  it('keeps the options when the queued item moves', async () => {
    await post('/api/schedule', { post: carousel, at: '2027-03-05T18:30:00+01:00', options: { location_id: '110123456789012' } })
    const [item] = (await manifest()).items

    const response = await post('/api/schedule/move', { item: item.id, at: '2027-03-06T18:30:00+01:00' })

    expect(response.status).toBe(200)
    expect((await manifest()).items[0]).toMatchObject({ at: '2027-03-06T18:30:00+01:00', options: { location_id: '110123456789012' } })
  })
})

describe('moving a queued carousel whose slides changed', () => {
  async function queued() {
    await post('/api/schedule', { post: carousel, at: '2027-03-05T18:30:00+01:00', options: { alt_text: ['The pier.', null] } })
    return (await manifest()) as { items: { id: string }[] }
  }

  it('refuses when the alt text no longer has one entry per slide, and writes nothing', async () => {
    const before = await queued()
    await write(join(rendersDir, 'harbour-lights/post-3.jpg'), 'a new third slide')

    const response = await post('/api/schedule/move', { item: before.items[0]!.id, at: '2027-03-06T18:30:00+01:00' })

    expect(response.status).toBe(422)
    expect((await response.json()).problems).toEqual([
      'The slides changed since the item was queued and its publishing options no longer fit them (options.alt_text does not have one entry per file): unschedule it and schedule it again.',
    ])
    expect(await manifest()).toEqual(before)
  })

  it('refuses when a slide with alt text became a video, and writes nothing', async () => {
    const before = await queued()
    await rm(join(rendersDir, 'harbour-lights/post-1.jpg'))
    await write(join(rendersDir, 'harbour-lights/post-1.mp4'), 'slide one, now a video')

    const response = await post('/api/schedule/move', { item: before.items[0]!.id, at: '2027-03-06T18:30:00+01:00' })

    expect(response.status).toBe(422)
    expect((await response.json()).problems).toEqual([
      'The slides changed since the item was queued and its publishing options no longer fit them (options.alt_text has text for slide 1, now a video): unschedule it and schedule it again.',
    ])
    expect(await manifest()).toEqual(before)
  })
})

describe('the length of an alt text', () => {
  it('is counted in code points, as the schema counts it: 1,000 emoji fit, 1,001 do not', async () => {
    const { optionsProblem } = await import('../shared/publishingOptions')

    expect(optionsProblem({ alt_text: ['😀'.repeat(1000), null] }, 'post', 2)).toBeUndefined()
    expect(optionsProblem({ alt_text: ['😀'.repeat(1001), null] }, 'post', 2)).toBe(
      'options.alt_text has an entry that is not text of 1 to 1000 characters or null',
    )
  })
})
