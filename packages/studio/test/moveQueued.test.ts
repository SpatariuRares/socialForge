import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { createScheduler, type Scheduler } from '../server/publishing/scheduling'
import { localQueueStore } from '../server/publishing/scheduling/localStore'
import { r2QueueStore, type R2Config } from '../server/publishing/scheduling/r2Store'
import { fakeS3, type FakeS3 } from './fakeS3'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import { calendarId } from '../shared/postIdentity'

const now = new Date('2027-03-01T10:00:00Z')
const carousel = calendarId('approved/2027-03-05-harbour-lights', 'carousel')
const reel = calendarId('approved/2027-03-05-harbour-lights', 'reel')
const first = '2027-03-05T18:30:00+01:00'
const later = '2027-03-08T12:30:00+01:00'

let root: string
let contentDir: string
let rendersDir: string

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-move-'))
  contentDir = join(root, 'content')
  rendersDir = join(root, 'renders')
  await write(
    join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'),
    JSON.stringify({ name: 'Harbour lights', formats: ['reel', 'carousel'], caption: 'Harbour lights at dusk.\n\n#harbour' }),
  )
  await write(join(rendersDir, 'harbour-lights/reel.mp4'), 'reel bytes')
  await write(join(rendersDir, 'harbour-lights/post-1.jpg'), 'slide one')
  await write(join(rendersDir, 'harbour-lights/post-2.jpg'), 'slide two')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('moving a queued item in the local queue', () => {
  let queueDir: string
  let scheduler: Scheduler
  let server: Server | undefined

  const manifest = async () => JSON.parse(await readFile(join(queueDir, 'manifest.json'), 'utf8'))
  const loadCalendar = () => {
    const project = { contentDir }
    return createProfileCalendar({ project, queue: { dir: queueDir } }).forScheduling
  }

  beforeEach(async () => {
    queueDir = join(root, 'queue')
    await write(join(queueDir, 'manifest.json'), '{ "version": 1, "items": [] }\n')
    scheduler = createScheduler({
      store: localQueueStore(queueDir),
      loadCalendar: loadCalendar(),
      files: { contentDir, rendersDir },
      config: { times: ['12:30', '18:30'], spacingMinutes: 120 },
      now: () => now,
    })
  })

  afterEach(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
    server = undefined
  })

  async function queued(postId = carousel, at = first) {
    const outcome = await scheduler.schedule(postId, at)
    if (outcome.status !== 'scheduled') throw new Error(`not scheduled: ${outcome.problems.join(' ')}`)
    return outcome.item
  }

  it('gives the item its new moment in place, with the same id and the media already uploaded', async () => {
    const item = await queued()
    const files = await readdir(join(queueDir, 'files'), { recursive: true })

    const outcome = await scheduler.move(item.id, later)

    expect(outcome).toMatchObject({ status: 'moved', problems: [] })
    expect((await manifest()).items).toEqual([{ ...item, at: later }])
    expect(await readdir(join(queueDir, 'files'), { recursive: true })).toEqual(files)
    const calendar = await loadCalendar()()
    expect(calendar.posts.filter((post) => post.queueItem === item.id)).toMatchObject([{ date: '2027-03-08', time: '12:30', state: 'queued' }])
  })

  it('does not count the item against itself: a slot one hour away raises no spacing warning', async () => {
    const item = await queued()

    const outcome = await scheduler.move(item.id, '2027-03-05T19:30:00+01:00')

    expect(outcome).toEqual({ status: 'moved', item: { ...item, at: '2027-03-05T19:30:00+01:00' }, problems: [], warnings: [] })
  })

  it('uploads the files again, and removes the old ones, when the rendered files changed since scheduling', async () => {
    const item = await queued()
    await write(join(rendersDir, 'harbour-lights/post-2.jpg'), 'slide two, fixed')

    const outcome = await scheduler.move(item.id, later)

    if (outcome.status !== 'moved') throw new Error('not moved')
    expect(outcome.item.keys).not.toEqual(item.keys)
    expect((await manifest()).items).toEqual([outcome.item])
    expect(await readFile(join(queueDir, 'files', outcome.item.keys[1]), 'utf8')).toBe('slide two, fixed')
    expect(await readdir(join(queueDir, 'files'))).toEqual([outcome.item.keys[0].split('/')[0]])
  })

  it('refuses a slot the checks block, and leaves the item where it was', async () => {
    const item = await queued()
    const other = await queued(reel, later)

    const taken = await scheduler.move(item.id, later)
    const past = await scheduler.move(item.id, '2027-02-20T12:30:00+01:00')

    expect(taken).toEqual({ status: 'refused', problems: [`The slot is taken by item ${other.id}.`], warnings: [] })
    expect(past).toMatchObject({ status: 'refused', problems: ['The slot is in the past.'] })
    expect((await manifest()).items).toEqual([item, other])
  })

  it('refuses an item the publisher is processing, and leaves it where it was', async () => {
    const item = await queued(reel)
    await writeFile(
      join(queueDir, 'containers.json'),
      JSON.stringify({ version: 1, items: { [item.id]: { container: '17900000000000001', created: '2027-03-05T17:30:00.000Z' } } }),
    )

    expect(await scheduler.move(item.id, later)).toEqual({
      status: 'refused',
      problems: [`Item ${item.id} is being processed by the publisher (containers.json lists its container): it stays where it is.`],
      warnings: [],
    })
    expect((await manifest()).items).toEqual([item])
  })

  it('refuses an item already published', async () => {
    const item = await queued()
    await writeFile(join(queueDir, 'published.json'), JSON.stringify({ version: 1, items: { [item.id]: { media: '1' } } }))

    expect(await scheduler.move(item.id, later)).toEqual({
      status: 'refused',
      problems: [`Item ${item.id} is already published: it stays where it is.`],
      warnings: [],
    })
    expect((await manifest()).items).toEqual([item])
  })

  it('answers POST /api/schedule/move with the outcome: 200 when moved, 422 when refused', async () => {
    const item = await queued()
    // The routes refuse what the page's calendar does not offer, as compose.ts wires them.
    const display = createProfileCalendar({ project: { contentDir }, queue: { dir: queueDir }, candidates: { rendersDir }, scheduling: { times: ['12:30', '18:30'] } })
    server = createStudioServer({ staticDir: root, loadCalendar: display.forDisplay, scheduler })
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const move = (body: unknown) =>
      fetch(`${base}/api/schedule/move`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

    const moved = await move({ item: item.id, at: later })
    const refused = await move({ item: item.id, at: '2027-03-08T12:30' })

    expect(moved.status).toBe(200)
    expect(await moved.json()).toMatchObject({ status: 'moved', item: { id: item.id, at: later } })
    expect(refused.status).toBe(422)
    expect((await refused.json()).problems).toEqual(['The slot is not an ISO 8601 moment with its offset.'])
  })
})

describe('moving a queued item on R2', () => {
  const config: R2Config = {
    accountId: 'testaccount',
    accessKeyId: 'test-access-key-id',
    secretAccessKey: 'test-secret-access-key',
    publicBucket: 'media',
    privateBucket: 'queue',
    publicUrl: 'https://media.example.org',
  }
  let s3: FakeS3
  let scheduler: Scheduler

  const items = () => JSON.parse(s3.text('queue/manifest.json') ?? '{}').items as { id: string; at: string; keys: string[] }[]
  const otherItem = (id: string, at: string) => ({
    id,
    kind: 'reel',
    at,
    name: 'Old mill',
    cf: 'approved/2027-03-04-old-mill',
    caption: 'An old mill.',
    files: [`https://media.example.org/${'a'.repeat(32)}/old-mill-reel.mp4`],
    keys: [`${'a'.repeat(32)}/old-mill-reel.mp4`],
  })
  /** Another Studio writes the manifest right before this Studio's next manifest write. */
  const anotherWriterAdds = (entry: ReturnType<typeof otherItem>) =>
    s3.beforePut('queue/manifest.json', () => {
      const current = JSON.parse(s3.text('queue/manifest.json') ?? '{ "version": 1, "items": [] }')
      s3.put('queue/manifest.json', JSON.stringify({ version: 1, items: [...current.items, entry] }))
    })

  beforeEach(() => {
    s3 = fakeS3()
    s3.put('queue/manifest.json', '{ "version": 1, "items": [] }')
    const project = { contentDir }
    scheduler = createScheduler({
      store: r2QueueStore(config, { fetch: s3.fetch }),
      loadCalendar: createProfileCalendar({ project }).forScheduling,
      files: { contentDir, rendersDir },
      config: { times: ['12:30', '18:30'], spacingMinutes: 120 },
      now: () => now,
    })
  })

  async function queued() {
    const outcome = await scheduler.schedule(carousel, first)
    if (outcome.status !== 'scheduled') throw new Error('not scheduled')
    return outcome.item
  }

  it('writes the new moment with one conditional manifest write and uploads nothing', async () => {
    const item = await queued()
    s3.requests.length = 0

    expect(await scheduler.move(item.id, later)).toMatchObject({ status: 'moved' })

    const puts = s3.requests.filter((request) => request.method === 'PUT')
    expect(puts.map((request) => `${request.bucket}/${request.key}`)).toEqual(['queue/manifest.json'])
    expect(puts[0].headers['if-match']).toBeDefined()
    expect(s3.requests.some((request) => request.method === 'DELETE')).toBe(false)
    expect(items()).toEqual([{ ...item, at: later }])
    expect(s3.keys('media')).toEqual(item.keys)
  })

  it('lets another computer with the same profile read the new date', async () => {
    const item = await queued()
    await scheduler.move(item.id, later)

    const elsewhere = r2QueueStore(config, { fetch: s3.fetch })

    expect((await elsewhere.readManifest()).items).toEqual([{ ...item, at: later }])
  })

  it('reads the queue again when another writer changed it in between, and keeps both items once each', async () => {
    const item = await queued()
    anotherWriterAdds(otherItem('2027-03-10-old-mill-reel', '2027-03-10T12:30:00+01:00'))

    expect(await scheduler.move(item.id, later)).toMatchObject({ status: 'moved' })

    expect(items().map((entry) => [entry.id, entry.at])).toEqual([
      [item.id, later],
      ['2027-03-10-old-mill-reel', '2027-03-10T12:30:00+01:00'],
    ])
    expect(s3.keys('media')).toEqual(item.keys)
  })

  it('refuses when the other writer took the new slot, and the item stays where it was', async () => {
    const item = await queued()
    anotherWriterAdds(otherItem('2027-03-08-old-mill-reel', later))

    expect(await scheduler.move(item.id, later)).toMatchObject({
      status: 'refused',
      problems: ['The slot is taken by item 2027-03-08-old-mill-reel.'],
    })
    expect(items().map((entry) => [entry.id, entry.at])).toEqual([
      [item.id, first],
      ['2027-03-08-old-mill-reel', later],
    ])
    expect(s3.keys('media')).toEqual(item.keys)
  })

  it('uploads the changed files under new keys and removes the old ones only after the manifest write', async () => {
    const item = await queued()
    await write(join(rendersDir, 'harbour-lights/post-1.jpg'), 'slide one, fixed')

    const outcome = await scheduler.move(item.id, later)

    if (outcome.status !== 'moved') throw new Error('not moved')
    expect(items()).toEqual([outcome.item])
    expect(s3.keys('media').sort()).toEqual([...outcome.item.keys].sort())
    expect(s3.text(`media/${outcome.item.keys[0]}`)).toBe('slide one, fixed')
  })
  // An object uploaded in parts has an ETag `<hash>-<parts>`, which is not the MD5 of its bytes.
  const asMultipart = (key: string, meta?: Record<string, string>) => {
    const object = s3.object(`media/${key}`)!
    object.etag = `"${'0'.repeat(32)}-2"`
    object.headers = { ...object.headers, ...meta }
    for (const name of Object.keys(object.headers)) if (meta === undefined && name.startsWith('x-amz-meta-')) delete object.headers[name]
  }

  it('uploads the files again when a stored file has a multipart ETag and no hash of Studio says it is the same', async () => {
    const item = await queued()
    asMultipart(item.keys[0])

    const outcome = await scheduler.move(item.id, later)

    if (outcome.status !== 'moved') throw new Error('not moved')
    expect(outcome.item.keys).not.toEqual(item.keys)
    expect(s3.text(`media/${outcome.item.keys[0]}`)).toBe('slide one')
  })

  it("keeps a file with a multipart ETag when its size and the hash Studio stored with it match", async () => {
    const item = await queued()
    asMultipart(item.keys[0], {})
    s3.requests.length = 0

    const outcome = await scheduler.move(item.id, later)

    expect(outcome).toMatchObject({ status: 'moved', item: { keys: item.keys } })
    expect(s3.requests.filter((request) => request.method === 'PUT').map((request) => request.key)).toEqual(['manifest.json'])
  })

  it('uploads again when the stored hash matches but the size does not', async () => {
    const item = await queued()
    asMultipart(item.keys[0], { 'content-length': '999' })

    const outcome = await scheduler.move(item.id, later)

    expect(outcome).toMatchObject({ status: 'moved' })
    expect((outcome as { item: { keys: string[] } }).item.keys).not.toEqual(item.keys)
  })
})

