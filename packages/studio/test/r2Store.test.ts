import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { r2QueueStore, type R2Config } from '../server/publishing/scheduling/r2Store'
import { QueueConflictError, QueueItemNotFoundError, type NewQueueItem } from '../server/publishing/scheduling/store'
import { fakeS3, type FakeS3 } from './fakeS3'

const SECRET = 'test-secret-access-key-0123456789abcdef'
const config: R2Config = {
  accountId: 'testaccount',
  accessKeyId: 'test-access-key-id',
  secretAccessKey: SECRET,
  publicBucket: 'media',
  privateBucket: 'queue',
  publicUrl: 'https://media.example.org',
}

let sourceDir: string
let s3: FakeS3

beforeEach(async () => {
  sourceDir = await mkdtemp(join(tmpdir(), 'studio-r2-src-'))
  await writeFile(join(sourceDir, 'post-1.jpg'), 'slide one')
  await writeFile(join(sourceDir, 'post-2.jpg'), 'slide two')
  await writeFile(join(sourceDir, 'reel.mp4'), 'reel bytes')
  s3 = fakeS3()
})

afterEach(async () => {
  await rm(sourceDir, { recursive: true, force: true })
})

const store = (overrides: Partial<R2Config> = {}) => r2QueueStore({ ...config, ...overrides }, { fetch: s3.fetch })
const item: NewQueueItem = {
  id: '2027-03-05-harbour-lights-carousel',
  kind: 'post',
  at: '2027-03-05T18:30:00+01:00',
  name: 'Harbour lights',
  cf: 'approved/2027-03-05-harbour-lights',
  caption: 'Harbour lights at dusk.\n\n#harbour',
}
const reelItem: NewQueueItem = { ...item, id: '2027-03-06-harbour-lights-reel', kind: 'reel', at: '2027-03-06T18:30:00+01:00' }
const files = () => [
  { path: join(sourceDir, 'post-1.jpg'), name: 'harbour-lights-post-1.jpg' },
  { path: join(sourceDir, 'post-2.jpg'), name: 'harbour-lights-post-2.jpg' },
]
const reelFiles = () => [{ path: join(sourceDir, 'reel.mp4'), name: 'harbour-lights-reel.mp4' }]
const manifest = () => JSON.parse(s3.text('queue/manifest.json') ?? 'null')
const puts = (bucketKey: string) => s3.requests.filter((request) => request.method === 'PUT' && `${request.bucket}/${request.key}` === bucketKey)

describe('the public media address', () => {
  it("names R2's S3 API address as a problem, and nothing for a public one", () => {
    expect(store({ publicUrl: 'https://testaccount.r2.cloudflarestorage.com' }).mediaProblem).toBe("The public media address is R2's S3 API address (r2.cloudflarestorage.com), which needs keys: Instagram cannot download from it. Use the media bucket's public address: its custom domain or its r2.dev address, under Settings, Public access of the bucket in R2.")
    expect(store().mediaProblem).toBeUndefined()
  })
})

describe('r2QueueStore', () => {
  it('reads a missing manifest as an empty queue with no revision', async () => {
    expect(await store().readManifest()).toEqual({ items: [], revision: null })
    expect(s3.requests[0].url).toBe('https://testaccount.r2.cloudflarestorage.com/queue/manifest.json')
  })

  it('reaches the private bucket on the endpoint of its jurisdiction', async () => {
    await store({ privateJurisdiction: 'eu' }).readManifest()
    expect(s3.requests[0].url).toBe('https://testaccount.eu.r2.cloudflarestorage.com/queue/manifest.json')
  })

  it('refuses a manifest of an unknown version', async () => {
    s3.put('queue/manifest.json', '{ "version": 2, "items": [] }')
    await expect(store().readManifest()).rejects.toThrow(/version 2 is not supported/)
  })

  it('uploads the files under a new random segment with immutable caching, then creates the manifest', async () => {
    const added = await store().addItem(item, files(), null)

    const [key1, key2] = added.item.keys
    expect(key1).toMatch(/^[0-9a-f]{32}\/harbour-lights-post-1\.jpg$/)
    expect(key2).toBe(`${key1.split('/')[0]}/harbour-lights-post-2.jpg`)
    expect(added.item).toEqual({ ...item, keys: [key1, key2], files: [`https://media.example.org/${key1}`, `https://media.example.org/${key2}`] })
    expect(s3.object(`media/${key2}`)).toMatchObject({
      headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' },
    })
    expect(s3.text(`media/${key1}`)).toBe('slide one')

    expect(manifest()).toEqual({ version: 1, items: [added.item] })
    expect(puts('queue/manifest.json')[0].headers).toMatchObject({ 'if-none-match': '*', 'content-type': 'application/json' })
    expect(added.revision).toBe(s3.object('queue/manifest.json')?.etag)
    expect(await store().readManifest()).toEqual({ items: [added.item], revision: added.revision })
  })

  it('publishes a reel as video/mp4 and adds it with If-Match on the current ETag, keeping the other items', async () => {
    s3.put('queue/manifest.json', JSON.stringify({ version: 1, items: [{ id: 'kept-as-is', anything: true }] }))
    const { revision } = await store().readManifest()

    const added = await store().addItem(reelItem, reelFiles(), revision)

    expect(s3.object(`media/${added.item.keys[0]}`)?.headers['content-type']).toBe('video/mp4')
    expect(puts('queue/manifest.json')[0].headers['if-match']).toBe(revision)
    expect(manifest().items).toEqual([{ id: 'kept-as-is', anything: true }, added.item])
  })

  it('never reuses a key segment', async () => {
    const first = await store().addItem(item, files(), null)
    const second = await store().addItem(reelItem, reelFiles(), first.revision)
    expect(second.item.keys[0].split('/')[0]).not.toBe(first.item.keys[0].split('/')[0])
  })

  it('refuses a file it cannot publish with the right content type, before uploading anything', async () => {
    await writeFile(join(sourceDir, 'notes.txt'), 'text')
    await expect(store().addItem(item, [{ path: join(sourceDir, 'notes.txt'), name: 'notes.txt' }], null)).rejects.toThrow(/notes\.txt/)
    expect(s3.keys('media')).toEqual([])
  })

  it('refuses a stale revision, and leaves no file behind', async () => {
    const first = await store().addItem(item, files(), null)

    await expect(store().addItem(reelItem, reelFiles(), null)).rejects.toBeInstanceOf(QueueConflictError)

    expect(manifest().items).toEqual([first.item])
    expect(s3.keys('media').sort()).toEqual([...first.item.keys].sort())
  })

  it('never lets two concurrent writers overwrite each other: the second write fails on the ETag and removes its files', async () => {
    s3.put('queue/manifest.json', '{ "version": 1, "items": [] }')
    const { revision } = await store().readManifest()
    let other: Awaited<ReturnType<ReturnType<typeof store>['addItem']>> | undefined
    // Another Studio writes the manifest between this writer's read and its write.
    s3.beforePut('queue/manifest.json', async () => {
      other = await store().addItem(reelItem, reelFiles(), revision)
    })

    await expect(store().addItem(item, files(), revision)).rejects.toBeInstanceOf(QueueConflictError)

    expect(manifest().items).toEqual([other?.item])
    expect(s3.keys('media')).toEqual(other?.item.keys)
  })

  it('removes the uploaded files when the manifest write fails', async () => {
    s3.failNext('PUT', 'queue/manifest.json', 500)

    await expect(store().addItem(item, files(), null)).rejects.toThrow(/manifest\.json.*500/)

    expect(s3.keys('media')).toEqual([])
    expect(s3.object('queue/manifest.json')).toBeUndefined()
  })

  it('writes after reading a weak ETag, as R2 answers a compressed manifest', async () => {
    const first = await store().addItem(item, files(), null)
    await store().addItem(reelItem, reelFiles(), first.revision)
    // R2 compresses the JSON it sends and weakens its ETag: W/"<md5>".
    const weak = (request: Request) =>
      s3.fetch(request).then((response) => {
        const etag = response.headers.get('etag')
        if (request.method !== 'GET' || !etag) return response
        const headers = new Headers(response.headers)
        headers.set('etag', `W/${etag}`)
        return new Response(response.body, { status: response.status, headers })
      })
    const weakStore = r2QueueStore(config, { fetch: weak })

    const snapshot = await weakStore.readManifest()
    expect(snapshot.revision).toBe(s3.object('queue/manifest.json')?.etag)
    await weakStore.removeItem(item.id, snapshot.revision)

    expect(manifest().items.map((entry: { id: string }) => entry.id)).toEqual([reelItem.id])
  })

  it('removes an item with a conditional write, then its files', async () => {
    const first = await store().addItem(item, files(), null)
    const second = await store().addItem(reelItem, reelFiles(), first.revision)

    const removed = await store().removeItem(item.id, second.revision)

    expect(removed.item).toEqual(first.item)
    expect(manifest().items).toEqual([second.item])
    expect(puts('queue/manifest.json').at(-1)?.headers['if-match']).toBe(second.revision)
    expect(s3.keys('media')).toEqual(second.item.keys)
    expect(removed.revision).toBe(s3.object('queue/manifest.json')?.etag)
  })

  it('refuses to remove on a stale revision, or an item it does not have, and keeps the files', async () => {
    const first = await store().addItem(item, files(), null)

    await expect(store().removeItem(item.id, null)).rejects.toBeInstanceOf(QueueConflictError)
    await expect(store().removeItem('missing', first.revision)).rejects.toBeInstanceOf(QueueItemNotFoundError)

    expect(manifest().items).toEqual([first.item])
    expect(s3.keys('media').sort()).toEqual([...first.item.keys].sort())
  })

  it('refuses a removal when another writer changed the manifest in between', async () => {
    const first = await store().addItem(item, files(), null)
    s3.beforePut('queue/manifest.json', async () => {
      await store().addItem(reelItem, reelFiles(), first.revision)
    })

    await expect(store().removeItem(item.id, first.revision)).rejects.toBeInstanceOf(QueueConflictError)

    expect(manifest().items.map((entry: { id: string }) => entry.id)).toEqual([item.id, reelItem.id])
    for (const key of first.item.keys) expect(s3.object(`media/${key}`)).toBeDefined()
  })

  it('deletes only keys it writes, `<random>/<file>`', async () => {
    s3.put('media/manifest.json', 'not ours')
    s3.put('queue/manifest.json', JSON.stringify({ version: 1, items: [{ ...item, files: [], keys: ['../manifest.json', 'manifest.json'] }] }))
    const { revision } = await store().readManifest()

    await store().removeItem(item.id, revision)

    expect(s3.requests.filter((request) => request.method === 'DELETE')).toEqual([])
  })

  it('reads the ids published.json records an outcome for', async () => {
    expect(await store().readOutcomes()).toEqual(new Map())
    s3.put('queue/published.json', JSON.stringify({ version: 1, items: { [item.id]: { media: '17890000000000001' } } }))
    expect(await store().readOutcomes()).toEqual(new Map([[item.id, { media: '17890000000000001' }]]))
  })

  it('signs its requests and never puts the secret in a request or an error', async () => {
    s3.failNext('GET', 'queue/manifest.json', 500)
    const error = await store()
      .readManifest()
      .catch((caught: Error) => caught)

    expect(String(error)).toMatch(/manifest\.json.*500/)
    expect(`${String(error)} ${(error as Error).stack} ${JSON.stringify(error)}`).not.toContain(SECRET)
    expect(s3.requests[0].headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=test-access-key-id\//)
    expect(JSON.stringify(s3.requests)).not.toContain(SECRET)
  })
})
