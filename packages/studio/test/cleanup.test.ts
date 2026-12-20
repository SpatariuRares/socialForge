import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { withReadiness } from '../server/publishing/attention'
import { readProjectCalendar } from '../server/publishing/project'
import { createScheduler, type Scheduler } from '../server/publishing/scheduling'
import { r2QueueStore, type R2Config } from '../server/publishing/scheduling/r2Store'
import { fakeS3, type FakeS3 } from './fakeS3'

const config: R2Config = {
  accountId: 'testaccount',
  accessKeyId: 'test-access-key-id',
  secretAccessKey: 'test-secret-access-key',
  publicBucket: 'media',
  privateBucket: 'queue',
  publicUrl: 'https://media.example.org',
}

let root: string
let contentDir: string
let s3: FakeS3
let scheduler: Scheduler

const segment = (letter: string) => letter.repeat(32)
/** A manifest item as Studio queues it, with its files in the public bucket. */
const item = (id: string, letter: string, cf: string) => ({
  id,
  kind: 'reel',
  at: '2027-03-05T18:30:00+01:00',
  name: id,
  cf,
  caption: 'A caption.',
  files: [`https://media.example.org/${segment(letter)}/${id}.mp4`],
  keys: [`${segment(letter)}/${id}.mp4`],
})
const published = item('2027-03-05-harbour-lights-reel', 'a', 'approved/2027-03-05-harbour-lights')
const recorded = item('2027-03-04-old-mill-reel', 'b', 'published/2027-03-04-old-mill')
const waiting = item('2027-03-09-new-pier-reel', 'c', 'approved/2027-03-09-new-pier')

const manifest = () => JSON.parse(s3.text('queue/manifest.json') ?? '{}')
const manifestIds = () => manifest().items.map((entry: { id: string }) => entry.id)
const writes = () => s3.requests.filter((request) => request.method === 'PUT' || request.method === 'DELETE')

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-cleanup-'))
  contentDir = join(root, 'content')
  await write(join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'), '{}')
  await write(join(contentDir, 'approved/2027-03-09-new-pier/copy.json'), '{}')
  await write(
    join(contentDir, 'published/2027-03-04-old-mill/publication.json'),
    JSON.stringify({ url: 'https://www.instagram.com/reel/OLDMILL/', date: '2027-03-05', account: 'example.page', formats: ['reel'] }),
  )
  s3 = fakeS3()
  s3.put('queue/manifest.json', JSON.stringify({ version: 1, items: [published, recorded, waiting] }))
  s3.put(
    'queue/published.json',
    JSON.stringify({
      version: 1,
      items: {
        [published.id]: { media: '1', permalink: 'https://www.instagram.com/reel/HARBOUR/' },
        [recorded.id]: { media: '2', permalink: 'https://www.instagram.com/reel/OLDMILL/' },
      },
    }),
  )
  for (const entry of [published, recorded, waiting]) s3.put(`media/${entry.keys[0]}`, 'video bytes')
  const project = { contentDir }
  scheduler = createScheduler({
    store: r2QueueStore(config, { fetch: s3.fetch }),
    loadCalendar: withReadiness(() => readProjectCalendar(project), project),
    files: { contentDir },
    config: { times: [], spacingMinutes: 120, account: 'example.page' },
    now: () => new Date('2027-03-10T10:00:00Z'),
  })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('previewing the cleanup of the queue on R2', () => {
  it('lists the items with an outcome, their files, and a warning for one not recorded yet, and writes nothing', async () => {
    expect(await scheduler.previewCleanup()).toEqual({
      items: [
        { id: published.id, name: published.name, keys: published.keys, warnings: ['Not recorded in the project yet: once cleaned up it can only be recorded by hand.'] },
        { id: recorded.id, name: recorded.name, keys: recorded.keys, warnings: [] },
      ],
    })
    expect(writes()).toEqual([])
  })
})

describe('cleaning up the queue on R2', () => {
  it('removes the published items from the manifest with a conditional write, then their public files', async () => {
    const etag = s3.object('queue/manifest.json')?.etag

    const outcome = await scheduler.cleanup([published.id, recorded.id])

    expect(outcome).toMatchObject({ status: 'cleaned', items: [{ id: published.id }, { id: recorded.id }] })
    expect(manifestIds()).toEqual([waiting.id])
    expect(s3.keys('media')).toEqual(waiting.keys)
    const manifestWrites = writes().filter((request) => request.key === 'manifest.json')
    expect(manifestWrites).toHaveLength(1)
    expect(manifestWrites[0].headers['if-match']).toBe(etag)
    // The outcomes stay: published.json is never written by Studio.
    expect(writes().some((request) => request.key === 'published.json')).toBe(false)
  })

  it('never touches an item without an outcome: the request is refused and nothing changes', async () => {
    const outcome = await scheduler.cleanup([published.id, waiting.id])

    expect(outcome).toEqual({ status: 'refused', problems: [`Item ${waiting.id} has no publication outcome: cleanup leaves it.`] })
    expect(manifestIds()).toEqual([published.id, recorded.id, waiting.id])
    expect(s3.keys('media')).toHaveLength(3)
    expect(writes()).toEqual([])
  })

  it('retries on the fresh manifest when another writer changed it, keeping the other writer\'s item', async () => {
    const added = item('2027-03-12-lighthouse-reel', 'd', 'approved/2027-03-12-lighthouse')
    s3.beforePut('queue/manifest.json', () => {
      s3.put('queue/manifest.json', JSON.stringify({ version: 1, items: [...manifest().items, added] }))
    })

    const outcome = await scheduler.cleanup([published.id])

    expect(outcome).toMatchObject({ status: 'cleaned', items: [{ id: published.id }] })
    expect(manifestIds()).toEqual([recorded.id, waiting.id, added.id])
    expect(s3.keys('media')).toEqual([...recorded.keys, ...waiting.keys].sort())
  })

  it('says there is nothing to clean up for an item already gone', async () => {
    expect(await scheduler.cleanup(['gone'])).toEqual({ status: 'refused', problems: ['Nothing to clean up.'] })
  })
})

describe('recording an item of the queue on R2', () => {
  it('dates the publication by the round report in the private bucket', async () => {
    s3.put(
      'queue/reports/2027-03-06T07:00:00.000Z.json',
      JSON.stringify({ version: 1, at: '2027-03-06T07:00:00.000Z', published: [{ id: published.id, media: '1' }], already: [], postponed: [], failed: [] }),
    )

    expect(await scheduler.previewRecord(published.id)).toEqual({
      status: 'planned',
      publication: { url: 'https://www.instagram.com/reel/HARBOUR/', date: '2027-03-06', account: 'example.page', formats: ['reel'] },
      changes: [
        'Write approved/2027-03-05-harbour-lights/publication.json',
        'Move approved/2027-03-05-harbour-lights to published/2027-03-05-harbour-lights',
      ],
    })
  })
})
