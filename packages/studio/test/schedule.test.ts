import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { createScheduler } from '../server/publishing/scheduling'
import { localQueueStore } from '../server/publishing/scheduling/localStore'
import { needsSymlinks } from './symlinks'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import { queueCalendarId, calendarId } from '../shared/postIdentity'

let root: string
let contentDir: string
let rendersDir: string
let queueDir: string
let server: Server
let baseUrl: string
let mediaRoots: string[]
const timeZone = process.env.TZ

const now = new Date('2027-03-01T10:00:00Z')
const reel = calendarId('approved/2027-03-05-harbour-lights', 'reel')
const carousel = calendarId('approved/2027-03-05-harbour-lights', 'carousel')
const draft = calendarId('drafts/2027-03-06-old-mill', 'image')

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

/** Every file under a folder, by its relative path, with a hash of its bytes. */
async function snapshot(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    files[relative(dir, path)] = createHash('sha256').update(await readFile(path)).digest('hex')
  }
  return files
}

beforeEach(async () => {
  mediaRoots = []
  root = await mkdtemp(join(tmpdir(), 'studio-schedule-'))
  contentDir = join(root, 'content')
  rendersDir = join(root, 'renders')
  queueDir = join(root, 'queue')
  await write(
    join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'),
    JSON.stringify({ name: 'Harbour lights', formats: ['reel', 'carousel'], caption: 'Harbour lights at dusk.\n\n#harbour #example' }),
  )
  await write(join(contentDir, 'drafts/2027-03-06-old-mill/copy.json'), JSON.stringify({ name: 'Old mill', formats: ['image'], caption: 'An old mill.' }))
  await write(join(rendersDir, 'harbour-lights/reel.mp4'), 'reel bytes')
  await write(join(rendersDir, 'harbour-lights/post-1.jpg'), 'slide one')
  await write(join(rendersDir, 'harbour-lights/post-2.jpg'), 'slide two')
  await write(join(rendersDir, 'old-mill/image.jpg'), 'image bytes')
  await write(join(queueDir, 'manifest.json'), '{ "version": 1, "items": [] }\n')

  const project = { contentDir }
  // As compose.ts wires them: the scheduler checks its view, the routes refuse what the page's calendar does not offer.
  const calendar = createProfileCalendar({ project, queue: { dir: queueDir }, candidates: { rendersDir }, scheduling: { times: ['12:30', '18:30'] } })
  const loadCalendar = calendar.forScheduling
  const scheduler = createScheduler({
    store: localQueueStore(queueDir),
    loadCalendar,
    files: { contentDir, rendersDir },
    config: { times: ['12:30', '18:30'], spacingMinutes: 120, mediaRoots },
    now: () => now,
  })
  server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay, scheduler })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  if (timeZone === undefined) delete process.env.TZ
  else process.env.TZ = timeZone
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const manifest = async () => JSON.parse(await readFile(join(queueDir, 'manifest.json'), 'utf8'))

describe('POST /api/schedule', () => {
  it('queues an approved post with its rendered files, and changes no file of the project', async () => {
    const before = { content: await snapshot(contentDir), renders: await snapshot(rendersDir) }

    const response = await post('/api/schedule', { post: carousel, at: '2027-03-05T18:30:00+01:00' })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({ status: 'scheduled', problems: [], warnings: [] })
    const [item] = (await manifest()).items
    expect(item).toMatchObject({
      id: '2027-03-05-harbour-lights-carousel',
      kind: 'post',
      at: '2027-03-05T18:30:00+01:00',
      name: 'Harbour lights',
      cf: 'approved/2027-03-05-harbour-lights',
      caption: 'Harbour lights at dusk.\n\n#harbour #example',
    })
    expect(item.keys.map((key: string) => key.split('/')[1])).toEqual(['harbour-lights-post-1.jpg', 'harbour-lights-post-2.jpg'])
    expect(await readFile(join(queueDir, 'files', item.keys[1]), 'utf8')).toBe('slide two')
    expect({ content: await snapshot(contentDir), renders: await snapshot(rendersDir) }).toEqual(before)

    const calendar = await (await fetch(`${baseUrl}/api/calendar`)).json()
    expect(calendar.posts.find((entry: { id: string }) => entry.id === queueCalendarId(item.id))).toMatchObject({
      state: 'queued',
      queueItem: item.id,
      readiness: 'approved',
    })
  })

  it('sends a caption.txt written with Windows line endings with plain line breaks', async () => {
    await write(join(contentDir, 'approved/2027-03-09-crlf-caption/copy.json'), JSON.stringify({ formats: ['image'] }))
    await write(join(rendersDir, 'crlf-caption/image.jpg'), 'image bytes')
    await write(join(rendersDir, 'crlf-caption/caption.txt'), 'First line.\r\n\r\n#crlf\r\n')

    const response = await post('/api/schedule', { post: calendarId('approved/2027-03-09-crlf-caption', 'image'), at: '2027-03-09T12:30:00Z' })

    expect(response.status).toBe(200)
    expect((await manifest()).items[0].caption).toBe('First line.\n\n#crlf')
  })

  it('refuses a post with problems and writes nothing', async () => {
    const response = await post('/api/schedule', { post: draft, at: '2027-03-06T12:30:00Z' })

    expect(response.status).toBe(422)
    // The publish offer refuses it first, with its reason.
    expect(await response.json()).toEqual({ status: 'refused', problems: ['Approve it first.'], warnings: [] })
    expect(await manifest()).toEqual({ version: 1, items: [] })
  })

  it('refuses the same post and format a second time', async () => {
    await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' })
    const again = await (await post('/api/schedule', { post: reel, at: '2027-03-06T12:30:00Z' })).json()
    expect(again.problems).toEqual(['It is already in the queue.'])
  })

  it('refuses an `at` without an offset', async () => {
    const body = await (await post('/api/schedule', { post: reel, at: '2027-03-05T12:30' })).json()
    expect(body.problems).toEqual(['The slot is not an ISO 8601 moment with its offset.'])
  })

  it('refuses a request that is not JSON, or comes from another web page', async () => {
    const plain = await fetch(`${baseUrl}/api/schedule`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ post: reel, at: '2027-03-05T12:30:00Z' }) })
    expect(plain.status).toBe(415)
    const foreign = await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' }, { origin: 'https://elsewhere.example' })
    expect(foreign.status).toBe(403)
    expect(await manifest()).toEqual({ version: 1, items: [] })
  })
})

/** A POST with any Host header (fetch cannot set it), as a page after DNS rebinding sends it. */
function rawPost(path: string, body: unknown, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const call = request(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers } }, (response) => {
      response.resume()
      resolve(response.statusCode ?? 0)
    })
    call.on('error', reject)
    call.end(JSON.stringify(body))
  })
}

describe('scheduling guards', () => {
  it('refuses a request whose Host or Origin is not this machine (DNS rebinding)', async () => {
    const port = new URL(baseUrl).port
    const body = { post: reel, at: '2027-03-05T12:30:00Z' }
    expect(await rawPost('/api/schedule', body, { host: `rebind.example:${port}`, origin: `http://rebind.example:${port}` })).toBe(403)
    expect(await rawPost('/api/schedule', body, { host: `rebind.example:${port}` })).toBe(403)
    expect(await rawPost('/api/schedule', body, { host: `localhost:${port}`, origin: `http://rebind.example:${port}` })).toBe(403)
    expect(await manifest()).toEqual({ version: 1, items: [] })
    expect(await rawPost('/api/schedule', body, { host: `localhost:${port}`, origin: `http://127.0.0.1:${port}` })).toBe(200)
  })

  it('refuses a rendered file whose real path is outside the renders folder, and copies nothing', async (context) => {
    needsSymlinks(context)
    const outside = join(root, 'outside')
    await write(join(outside, 'reel.mp4'), 'not a project file')
    await write(join(contentDir, 'approved/2027-03-07-linked-post/copy.json'), JSON.stringify({ formats: ['reel'], caption: 'Linked.' }))
    await symlink(outside, join(rendersDir, 'linked-post'), 'dir')

    const checked = await post('/api/schedule/check', { post: calendarId('approved/2027-03-07-linked-post', 'reel'), at: '2027-03-07T12:30:00Z' })
    expect(await checked.json()).toEqual({ problems: ['A rendered file is outside the project: reel.mp4.'], warnings: [] })

    const response = await post('/api/schedule', { post: calendarId('approved/2027-03-07-linked-post', 'reel'), at: '2027-03-07T12:30:00Z' })

    expect(response.status).toBe(422)
    expect((await response.json()).problems).toEqual(['A rendered file is outside the project: reel.mp4.'])
    expect(await manifest()).toEqual({ version: 1, items: [] })
  })

  it('allows media under an explicit trusted root and rechecks a retargeted link when scheduling', async (context) => {
    needsSymlinks(context)
    const trusted = join(root, 'delivery')
    const untrusted = join(root, 'elsewhere')
    await write(join(trusted, 'reel.mp4'), 'trusted reel bytes')
    await write(join(untrusted, 'reel.mp4'), 'untrusted reel bytes')
    mediaRoots.push(trusted)
    await write(join(contentDir, 'approved/2027-03-08-delivery-link/copy.json'), JSON.stringify({ formats: ['reel'], caption: 'Linked.' }))
    const link = join(rendersDir, 'delivery-link')
    await symlink(trusted, link, 'dir')

    expect(await (await post('/api/schedule/check', { post: calendarId('approved/2027-03-08-delivery-link', 'reel'), at: '2027-03-08T12:30:00Z' })).json())
      .toEqual({ problems: [], warnings: [] })
    await rm(link)
    await symlink(untrusted, link, 'dir')
    const response = await post('/api/schedule', { post: calendarId('approved/2027-03-08-delivery-link', 'reel'), at: '2027-03-08T12:30:00Z' })
    expect(response.status).toBe(422)
    expect((await response.json()).problems).toEqual(['A rendered file is outside the project: reel.mp4.'])
    expect(await manifest()).toEqual({ version: 1, items: [] })

    await rm(link)
    await symlink(trusted, link, 'dir')
    await rm(join(trusted, 'reel.mp4'))
    await symlink(join(untrusted, 'reel.mp4'), join(trusted, 'reel.mp4'))
    const nestedCheck = await post('/api/schedule/check', { post: calendarId('approved/2027-03-08-delivery-link', 'reel'), at: '2027-03-08T12:30:00Z' })
    expect(await nestedCheck.json()).toEqual({ problems: ['A rendered file is missing: reel.mp4.'], warnings: [] })
    const nestedSchedule = await post('/api/schedule', { post: calendarId('approved/2027-03-08-delivery-link', 'reel'), at: '2027-03-08T12:30:00Z' })
    expect(nestedSchedule.status).toBe(422)
    expect(await manifest()).toEqual({ version: 1, items: [] })

    await rm(join(trusted, 'reel.mp4'))
    // Keep the existing regular-file rule even under an allowed delivery directory.
    await symlink(trusted, join(trusted, 'reel.mp4'), 'dir')
    const directoryCheck = await post('/api/schedule/check', { post: calendarId('approved/2027-03-08-delivery-link', 'reel'), at: '2027-03-08T12:30:00Z' })
    expect(await directoryCheck.json()).toEqual({ problems: ['A rendered file is missing: reel.mp4.'], warnings: [] })
    await rm(join(trusted, 'reel.mp4'))
    await write(join(trusted, 'reel.mp4'), 'trusted reel bytes')
    const scheduled = await (await post('/api/schedule', { post: calendarId('approved/2027-03-08-delivery-link', 'reel'), at: '2027-03-08T12:30:00Z' })).json()
    expect(scheduled.status).toBe('scheduled')
    expect(await readFile(join(queueDir, 'files', scheduled.item.keys[0]), 'utf8')).toBe('trusted reel bytes')
  })

  it('queues one of two concurrent schedules of the same reel, and refuses the other', async () => {
    const replies = await Promise.all([
      post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' }),
      post('/api/schedule', { post: reel, at: '2027-03-06T12:30:00Z' }),
    ])
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 422])
    expect((await manifest()).items).toHaveLength(1)
  })

  it('keeps both of two concurrent schedules of different posts', async () => {
    await Promise.all([
      post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' }),
      post('/api/schedule', { post: carousel, at: '2027-03-06T18:30:00Z' }),
    ])
    expect((await manifest()).items.map((item: { id: string }) => item.id).sort()).toEqual([
      '2027-03-05-harbour-lights-reel',
      '2027-03-06-harbour-lights-carousel',
    ])
  })
})

describe('POST /api/schedule/check', () => {
  it('returns the problems and warnings of a slot without writing anything', async () => {
    await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' })
    const response = await post('/api/schedule/check', { post: carousel, at: '2027-03-05T13:30:00Z' })

    expect(await response.json()).toEqual({
      problems: [],
      warnings: [
        'Within 2 hours of item 2027-03-05-harbour-lights-reel (2027-03-05T12:30:00Z).',
      ],
    })
    expect((await manifest()).items).toHaveLength(1)
  })
})

describe('GET /api/schedule/slots', () => {
  it('suggests the configured times of the next 7 days that are free and raise no warning', async () => {
    process.env.TZ = 'UTC'
    await post('/api/schedule', { post: reel, at: '2027-03-03T12:30:00Z' })
    const response = await fetch(`${baseUrl}/api/schedule/slots?post=${encodeURIComponent(carousel)}&from=2027-03-01`)

    // Only the reel's own slot is taken: the carousel may go before or after it.
    const days = ['01', '02', '03', '04', '05', '06', '07']
    const all = days.flatMap((day) => [`2027-03-${day}T12:30:00Z`, `2027-03-${day}T18:30:00Z`])
    expect(await response.json()).toEqual({ slots: all.filter((slot) => slot !== '2027-03-03T12:30:00Z') })
  })

  it("writes the slots with the offset of the profile's time zone, not this machine's", async () => {
    process.env.TZ = 'UTC'
    const project = { contentDir }
    const scheduler = createScheduler({
      store: localQueueStore(queueDir),
      loadCalendar: createProfileCalendar({ project, queue: { dir: queueDir } }).forScheduling,
      files: { contentDir, rendersDir },
      config: { times: ['12:30'], spacingMinutes: 120, mediaRoots, timeZone: 'Europe/Rome' },
      now: () => now,
    })

    // Rome moves to summer time on 2027-03-28.
    expect(await scheduler.slots(carousel, '2027-03-27', 2)).toEqual(['2027-03-27T12:30:00+01:00', '2027-03-28T12:30:00+02:00'])
  })
})

describe('POST /api/unschedule', () => {
  it('removes an item that has not gone out, and its files', async () => {
    const { item } = await (await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' })).json()

    const response = await post('/api/unschedule', { item: item.id })

    expect(response.status).toBe(200)
    expect(await manifest()).toEqual({ version: 1, items: [] })
    expect(await readdir(join(queueDir, 'files'))).toEqual([])
  })

  it('keeps an item that published.json records', async () => {
    const { item } = await (await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' })).json()
    await writeFile(join(queueDir, 'published.json'), JSON.stringify({ version: 1, items: { [item.id]: { media: '1' } } }))

    const response = await post('/api/unschedule', { item: item.id })

    expect(response.status).toBe(422)
    expect((await response.json()).problems).toEqual(['It is already published: it stays in the queue.'])
    expect((await manifest()).items).toHaveLength(1)
  })
})

describe('POST /api/unschedule while the publisher processes the item', () => {
  it('keeps an item that containers.json lists', async () => {
    const { item } = await (await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' })).json()
    await writeFile(
      join(queueDir, 'containers.json'),
      JSON.stringify({ version: 1, items: { [item.id]: { container: '17900000000000001', created: '2027-03-05T12:30:00.000Z' } } }),
    )

    const response = await post('/api/unschedule', { item: item.id })

    expect(response.status).toBe(422)
    expect((await response.json()).problems).toEqual([
      `Item ${item.id} is being processed by the publisher (containers.json lists its container): it stays in the queue.`,
    ])
    expect((await manifest()).items).toHaveLength(1)
  })

  it('removes an item when containers.json lists only others', async () => {
    const { item } = await (await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' })).json()
    await writeFile(
      join(queueDir, 'containers.json'),
      JSON.stringify({ version: 1, items: { 'another-reel': { container: '17900000000000001', created: '2027-03-05T12:30:00.000Z' } } }),
    )

    expect((await post('/api/unschedule', { item: item.id })).status).toBe(200)
    expect((await manifest()).items).toEqual([])
  })

  it('keeps every item when containers.json cannot be read', async () => {
    const { item } = await (await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00Z' })).json()
    await writeFile(join(queueDir, 'containers.json'), JSON.stringify({ version: 2, items: {} }))

    const response = await post('/api/unschedule', { item: item.id })

    expect(response.status).toBe(422)
    expect((await response.json()).problems).toEqual([
      `containers.json cannot be read (version 2 is not supported, Studio reads version 1), so Studio cannot tell whether the publisher is processing item ${item.id}: it stays in the queue.`,
    ])
    expect((await manifest()).items).toHaveLength(1)
  })
})

describe('scheduling routes without a scheduler', () => {
  it('answers 404', async () => {
    const plain = createStudioServer({ staticDir: root })
    await new Promise<void>((resolve) => plain.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${(plain.address() as AddressInfo).port}/api/schedule`
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    await new Promise<void>((resolve) => plain.close(() => resolve()))
    expect(response.status).toBe(404)
  })
})
