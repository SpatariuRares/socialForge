import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { localQueueStore } from '../server/publishing/scheduling/localStore'
import { QueueConflictError, type NewQueueItem } from '../server/publishing/scheduling/store'
import { readQueueCalendar } from '../server/publishing/sources/queue'
import { useQueueExample } from './queueContract'
import { queueCalendarId } from '../shared/postIdentity'

let queueDir: string
let sourceDir: string

beforeEach(async () => {
  queueDir = await mkdtemp(join(tmpdir(), 'studio-store-'))
  sourceDir = await mkdtemp(join(tmpdir(), 'studio-store-src-'))
  await writeFile(join(sourceDir, 'post-1.jpg'), 'slide one')
  await writeFile(join(sourceDir, 'post-2.jpg'), 'slide two')
})

afterEach(async () => {
  await rm(queueDir, { recursive: true, force: true })
  await rm(sourceDir, { recursive: true, force: true })
})

const item: NewQueueItem = {
  id: '2027-03-05-harbour-lights-carousel',
  kind: 'post',
  at: '2027-03-05T18:30:00+01:00',
  name: 'Harbour lights',
  cf: 'approved/2027-03-05-harbour-lights',
  caption: 'Harbour lights at dusk.\n\n#harbour',
}
const files = () => [
  { path: join(sourceDir, 'post-1.jpg'), name: 'harbour-lights-post-1.jpg' },
  { path: join(sourceDir, 'post-2.jpg'), name: 'harbour-lights-post-2.jpg' },
]

describe('localQueueStore', () => {
  it('reads a missing manifest as an empty queue with no revision', async () => {
    expect(await localQueueStore(queueDir).readManifest()).toEqual({ items: [], revision: null })
  })

  it('refuses a manifest of an unknown version', async () => {
    await useQueueExample('invalid/manifest-unknown-version.json', queueDir, 'manifest.json')
    await expect(localQueueStore(queueDir).readManifest()).rejects.toThrow(/version 2 is not supported/)
  })

  it('adds an item with its files next to the manifest, in the contract format', async () => {
    const store = localQueueStore(queueDir)
    const added = await store.addItem(item, files(), null)

    const manifest = JSON.parse(await readFile(join(queueDir, 'manifest.json'), 'utf8'))
    expect(manifest.version).toBe(1)
    expect(manifest.items).toEqual([added.item])
    const [key1, key2] = added.item.keys
    expect(key1).toMatch(/^[0-9a-f]{32}\/harbour-lights-post-1\.jpg$/)
    expect(key2.split('/')[0]).toBe(key1.split('/')[0])
    expect(added.item).toMatchObject({ ...item, files: added.item.keys.map((key) => expect.stringMatching(new RegExp(`^file://.*/${key}$`))) })
    expect(await readFile(fileURLToPath(added.item.files[1]), 'utf8')).toBe('slide two')
    expect(await readFile(join(queueDir, 'files', key1), 'utf8')).toBe('slide one')
    expect(added.revision).toBe((await store.readManifest()).revision)

    const calendar = await readQueueCalendar({ dir: queueDir })
    expect(calendar.posts).toMatchObject([{ id: queueCalendarId(item.id), kind: 'carousel', date: '2027-03-05', time: '18:30', state: 'queued' }])
  })

  it('keeps the other items of the manifest as they are', async () => {
    await useQueueExample('valid/manifest.json', queueDir, 'manifest.json')
    const before = JSON.parse(await readFile(join(queueDir, 'manifest.json'), 'utf8'))
    const store = localQueueStore(queueDir)

    await store.addItem(item, files(), (await store.readManifest()).revision)

    const after = JSON.parse(await readFile(join(queueDir, 'manifest.json'), 'utf8'))
    expect(after.items.slice(0, -1)).toEqual(before.items)
  })

  it('refuses a write on a revision that is not the current one, and removes the files it copied', async () => {
    const store = localQueueStore(queueDir)
    const first = await store.addItem(item, files(), null)

    await expect(store.addItem({ ...item, id: 'other' }, files(), null)).rejects.toBeInstanceOf(QueueConflictError)
    await expect(store.removeItem(item.id, 'stale')).rejects.toBeInstanceOf(QueueConflictError)

    expect(await readdir(join(queueDir, 'files'))).toEqual([first.item.keys[0].split('/')[0]])
    expect((await store.readManifest()).items).toEqual([first.item])
  })

  it('removes an item and its files', async () => {
    const store = localQueueStore(queueDir)
    const added = await store.addItem(item, files(), null)

    const removed = await store.removeItem(item.id, added.revision)

    expect(removed.item).toEqual(added.item)
    expect((await store.readManifest()).items).toEqual([])
    expect(await readdir(join(queueDir, 'files'))).toEqual([])
  })

  it('reads the ids that published.json records', async () => {
    await useQueueExample('valid/published.json', queueDir, 'published.json')
    const ids = (await localQueueStore(queueDir).readOutcomes()).keys()
    expect([...ids].sort()).toEqual(['2027-01-04-an-item-no-longer-in-the-manifest', '2027-01-11-corner-bakery-post', '2027-01-11-corner-bakery-reel'])
  })
})

describe('round reports in a local folder', () => {
  // Windows forbids ':' in a file name: there a report is named with '_' in its place.
  const report = (at: string, id: string) =>
    JSON.stringify({ version: 1, at, published: [{ id, media: '17900000000000001' }], already: [], postponed: [], failed: [] })

  it('reads a report named with _ for :, by the time it stands for', async () => {
    await mkdir(join(queueDir, 'reports'))
    await writeFile(join(queueDir, 'reports', '2027-03-05T17_30_00.000Z.json'), report('2027-03-05T17:30:00.000Z', 'early'))
    await writeFile(join(queueDir, 'reports', '2027-03-05T23_15_00.000Z.json'), report('2027-03-05T23:15:00.000Z', 'late'))
    const store = localQueueStore(queueDir)

    expect(await store.publishedRound('late', '2027-03-05T17:45:00.000Z')).toBe('2027-03-05T23:15:00.000Z')
    expect(await store.publishedRound('early', '2027-03-05T17:45:00.000Z')).toBeUndefined()
  })
})
