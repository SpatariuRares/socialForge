import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createScheduler, type Scheduler } from '../server/publishing/scheduling'
import { r2QueueStore, type R2Config } from '../server/publishing/scheduling/r2Store'
import { fakeS3, type FakeS3 } from './fakeS3'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import { calendarId } from '../shared/postIdentity'

const config: R2Config = {
  accountId: 'testaccount',
  accessKeyId: 'test-access-key-id',
  secretAccessKey: 'test-secret-access-key',
  publicBucket: 'media',
  privateBucket: 'queue',
  publicUrl: 'https://media.example.org',
}
const now = new Date('2027-03-01T10:00:00Z')
const carousel = calendarId('approved/2027-03-05-harbour-lights', 'carousel')
const at = '2027-03-05T18:30:00+01:00'

let root: string
let s3: FakeS3
let scheduler: Scheduler

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

/** An item another Studio queued, as it writes it. */
const otherItem = (id: string, moment: string) => ({
  id,
  kind: 'reel',
  at: moment,
  name: 'Old mill',
  cf: 'approved/2027-03-04-old-mill',
  caption: 'An old mill.',
  files: [`https://media.example.org/${'a'.repeat(32)}/old-mill-reel.mp4`],
  keys: [`${'a'.repeat(32)}/old-mill-reel.mp4`],
})

/** Another writer replaces the manifest right before this Studio's next manifest write. */
const anotherWriterAdds = (entry: ReturnType<typeof otherItem>) =>
  s3.beforePut('queue/manifest.json', () => {
    const current = JSON.parse(s3.text('queue/manifest.json') ?? '{ "version": 1, "items": [] }')
    s3.put('queue/manifest.json', JSON.stringify({ version: 1, items: [...current.items, entry] }))
  })

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-schedule-r2-'))
  const contentDir = join(root, 'content')
  const rendersDir = join(root, 'renders')
  await write(
    join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'),
    JSON.stringify({ name: 'Harbour lights', formats: ['reel', 'carousel'], caption: 'Harbour lights at dusk.\n\n#harbour' }),
  )
  await write(join(rendersDir, 'harbour-lights/post-1.jpg'), 'slide one')
  await write(join(rendersDir, 'harbour-lights/post-2.jpg'), 'slide two')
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

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const manifestIds = () => JSON.parse(s3.text('queue/manifest.json') ?? '{}').items.map((entry: { id: string }) => entry.id)

describe('scheduling on R2 while another Studio writes the queue', () => {
  it('retries on the fresh manifest and keeps both items when the other writer took another slot', async () => {
    anotherWriterAdds(otherItem('2027-03-10-old-mill-reel', '2027-03-10T12:30:00+01:00'))

    const outcome = await scheduler.schedule(carousel, at)

    expect(outcome).toMatchObject({ status: 'scheduled', problems: [] })
    expect(manifestIds()).toEqual(['2027-03-10-old-mill-reel', '2027-03-05-harbour-lights-carousel'])
    // The upload of the failed attempt was removed: only the kept item's files are left.
    expect(s3.keys('media')).toEqual(outcome.status === 'scheduled' ? outcome.item.keys : [])
  })

  it('runs the checks again on the fresh manifest and refuses when the other writer took the same slot', async () => {
    anotherWriterAdds(otherItem('2027-03-05-old-mill-reel', at))

    const outcome = await scheduler.schedule(carousel, at)

    expect(outcome).toMatchObject({ status: 'refused', problems: ['The slot is taken by item 2027-03-05-old-mill-reel.'] })
    expect(manifestIds()).toEqual(['2027-03-05-old-mill-reel'])
    expect(s3.keys('media')).toEqual([])
  })
})

describe('unscheduling on R2', () => {
  it('refuses an item the publisher is processing: containers.json in the private bucket lists it', async () => {
    const outcome = await scheduler.schedule(carousel, at)
    if (outcome.status !== 'scheduled') throw new Error('not scheduled')
    s3.put(
      'queue/containers.json',
      JSON.stringify({ version: 1, items: { [outcome.item.id]: { container: '17900000000000001', created: '2027-03-05T17:30:00.000Z' } } }),
    )

    expect(await scheduler.unschedule(outcome.item.id)).toEqual({
      status: 'refused',
      problems: [`Item ${outcome.item.id} is being processed by the publisher (containers.json lists its container): it stays in the queue.`],
    })
    expect(manifestIds()).toEqual([outcome.item.id])
    expect(s3.keys('media')).toEqual(outcome.item.keys)
  })

  it('removes an item when there is no containers.json', async () => {
    const outcome = await scheduler.schedule(carousel, at)
    if (outcome.status !== 'scheduled') throw new Error('not scheduled')

    expect(await scheduler.unschedule(outcome.item.id)).toMatchObject({ status: 'unscheduled' })
    expect(manifestIds()).toEqual([])
  })
})
