// Publishing image posts and carousels, through the Worker as deployed, against
// a simulated Graph API (test/instagram.ts). No request ever reaches Meta.
import { describe, expect, it } from 'vitest'

import manifest from '../../../contracts/queue/examples/valid/manifest.json'
import { simulatedInstagram } from './instagram'
import { memoryBucket, NO_SPACING, runCron, TEST_SECRET } from './support'

const [REEL_ITEM, CAROUSEL_ITEM, IMAGE_ITEM] = manifest.items
const REEL = REEL_ITEM!.id
const CAROUSEL = CAROUSEL_ITEM!.id // 2 files, at 17:30Z on 12 January
const IMAGE = IMAGE_ITEM!.id // 1 file, at 09:15Z on 14 January
const NOW = '2027-01-14T10:00:00Z'
const REPORT = 'reports/2027-01-14T10:00:00.000Z.json'

const queue = (...items: (typeof manifest.items)[number][]) => ({ version: 1, items })

describe('an image post', () => {
  it('is one container with the image and the caption, then published and recorded', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const instagram = simulatedInstagram()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toEqual([{ image_url: IMAGE_ITEM!.files[0], caption: IMAGE_ITEM!.caption }])
    const media = instagram.profile[0]!
    expect(instagram.published()[0]!.params).toEqual({ creation_id: 'c1' })
    expect(store.json('published.json')).toEqual({
      version: 1,
      items: { [IMAGE]: { media: media.id, permalink: media.permalink } },
    })
    expect(store.json(REPORT)).toEqual({
      version: 1,
      at: '2027-01-14T10:00:00.000Z',
      published: [{ id: IMAGE, media: media.id, permalink: media.permalink }],
      already: [],
      postponed: [],
      failed: [],
    })
  })
})

describe('a carousel', () => {
  it('is one child container per image, then the parent with the children in order, then published', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!) })
    const instagram = simulatedInstagram()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toEqual([
      { image_url: CAROUSEL_ITEM!.files[0], is_carousel_item: 'true' },
      { image_url: CAROUSEL_ITEM!.files[1], is_carousel_item: 'true' },
      { media_type: 'CAROUSEL', children: 'c1,c2', caption: CAROUSEL_ITEM!.caption },
    ])
    expect(instagram.published().map((call) => call.params)).toEqual([{ creation_id: 'c3' }])
    const media = instagram.profile[0]!
    expect(store.json('published.json').items).toEqual({ [CAROUSEL]: { media: media.id, permalink: media.permalink } })
    expect(store.json(REPORT).published).toEqual([{ id: CAROUSEL, media: media.id, permalink: media.permalink }])
  })

  it('waits until every child is FINISHED before the parent', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!) })
    const waits: number[] = []
    // The second image takes three status reads to finish.
    const instagram = simulatedInstagram({
      status: (child, poll) => (child.image_url === CAROUSEL_ITEM!.files[1] && poll < 3 ? 'IN_PROGRESS' : 'FINISHED'),
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch, sleep: async (ms) => void waits.push(ms) })

    expect(waits).toEqual([5000, 5000, 5000])
    expect(instagram.created()).toHaveLength(3)
    expect(store.json(REPORT).published).toHaveLength(1)
  })

  it('publishes once when all six slides are ready but the parent finishes on the last poll', async () => {
    const keys = Array.from({ length: 6 }, (_, index) => `q/example/post-${index + 1}.jpg`)
    const item = { ...CAROUSEL_ITEM!, keys, files: keys.map((key) => `https://media.example.org/${key}`) }
    const store = memoryBucket({ 'manifest.json': queue(item) })
    const waits: number[] = []
    const instagram = simulatedInstagram({
      status: (container, poll) => (container.media_type === 'CAROUSEL' && poll < 5 ? 'IN_PROGRESS' : 'FINISHED'),
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch, sleep: async (ms) => void waits.push(ms) })

    expect(store.json(REPORT).failed).toEqual([])
    expect(waits).toEqual([5000, 5000, 5000, 5000, 5000])
    expect(instagram.calls.filter((call) => call.path === '/c7')).toHaveLength(6)
    expect(instagram.published().map((call) => call.params.creation_id)).toEqual(['c7'])
    expect(store.json('published.json').items[CAROUSEL].media).toBe(instagram.profile[0]!.id)

    const recorded = store.objects.get('published.json')
    await runCron('2027-01-14T10:15:00Z', store.bucket, undefined, { fetch: instagram.fetch })
    expect(instagram.published()).toHaveLength(1)
    expect(store.objects.get('published.json')).toBe(recorded)
  })

  it('postpones a slow parent without publishing and retries with a fresh carousel next round', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!) })
    let ready = false
    const instagram = simulatedInstagram({
      status: (container) => (container.media_type === 'CAROUSEL' && !ready ? 'IN_PROGRESS' : 'FINISHED'),
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.calls.filter((call) => call.path === '/c3')).toHaveLength(6)
    expect(instagram.published()).toEqual([])
    expect(store.objects.has('published.json')).toBe(false)
    expect(store.json(REPORT).postponed).toEqual([{ id: CAROUSEL, reason: 'processing' }])
    expect(store.json(REPORT).failed).toEqual([])

    ready = true
    await runCron('2027-01-14T10:15:00Z', store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.published().map((call) => call.params.creation_id)).toEqual(['c6'])
    expect(store.json('published.json').items[CAROUSEL].media).toBe(instagram.profile[0]!.id)
  })

  it.each(['ERROR', 'EXPIRED'] as const)('reports a parent in %s without trying to publish it', async (status) => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!) })
    const instagram = simulatedInstagram({
      status: (container) => (container.media_type === 'CAROUSEL' ? status : 'FINISHED'),
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.published()).toEqual([])
    expect(store.objects.has('published.json')).toBe(false)
    expect(store.json(REPORT).failed).toEqual([
      { id: CAROUSEL, error: `waiting for the carousel container: carousel container has status ${status}` },
    ])
  })

  it('still processing after the wait is postponed with `processing`, without a parent; the next round starts again', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!) })
    let ready = false
    const instagram = simulatedInstagram({ status: () => (ready ? 'FINISHED' : 'IN_PROGRESS') })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toEqual([
      { image_url: CAROUSEL_ITEM!.files[0], is_carousel_item: 'true' },
      { image_url: CAROUSEL_ITEM!.files[1], is_carousel_item: 'true' },
    ])
    expect(instagram.published()).toEqual([])
    expect(store.json(REPORT).postponed).toEqual([{ id: CAROUSEL, reason: 'processing' }])
    expect(store.objects.has('published.json')).toBe(false)

    ready = true
    await runCron('2027-01-14T10:15:00Z', store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created().slice(2)).toEqual([
      { image_url: CAROUSEL_ITEM!.files[0], is_carousel_item: 'true' },
      { image_url: CAROUSEL_ITEM!.files[1], is_carousel_item: 'true' },
      { media_type: 'CAROUSEL', children: 'c3,c4', caption: CAROUSEL_ITEM!.caption },
    ])
    expect(store.json('reports/2027-01-14T10:15:00.000Z.json').published).toHaveLength(1)
  })

  it('with a child in ERROR fails for the round, without a parent', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!) })
    const instagram = simulatedInstagram({
      status: (child) => (child.image_url === CAROUSEL_ITEM!.files[1] ? 'ERROR' : 'FINISHED'),
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toHaveLength(2)
    expect(store.json(REPORT).failed).toEqual([
      { id: CAROUSEL, error: 'waiting for the carousel images: carousel image 2 has status ERROR' },
    ])
  })
})

describe('a carousel with a video slide', () => {
  const MIXED = {
    ...CAROUSEL_ITEM!,
    files: [CAROUSEL_ITEM!.files[0]!, CAROUSEL_ITEM!.files[1]!.replace(/\.jpg$/, '.mp4')],
  }

  it('creates the video as a VIDEO child with video_url, waits until it is FINISHED, then the parent', async () => {
    const store = memoryBucket({ 'manifest.json': queue(MIXED) })
    const instagram = simulatedInstagram({ status: (child, poll) => (child.video_url && poll < 2 ? 'IN_PROGRESS' : 'FINISHED') })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toEqual([
      { image_url: MIXED.files[0], is_carousel_item: 'true' },
      { media_type: 'VIDEO', video_url: MIXED.files[1], is_carousel_item: 'true' },
      { media_type: 'CAROUSEL', children: 'c1,c2', caption: MIXED.caption },
    ])
    expect(store.json(REPORT).published.map((outcome: { id: string }) => outcome.id)).toEqual([CAROUSEL])
  })

  it('still processing after the wait is postponed with `processing`', async () => {
    const store = memoryBucket({ 'manifest.json': queue(MIXED) })
    const instagram = simulatedInstagram({ status: (child) => (child.video_url ? 'IN_PROGRESS' : 'FINISHED') })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(store.json(REPORT).postponed).toEqual([{ id: CAROUSEL, reason: 'processing' }])
    expect(instagram.published()).toEqual([])
  })
})

describe('a single-file post', () => {
  it('that is a video fails, with nothing created: a single-file post is an image', async () => {
    const video = { ...IMAGE_ITEM!, files: [IMAGE_ITEM!.files[0]!.replace(/\.jpg$/, '.mp4')] }
    const store = memoryBucket({ 'manifest.json': queue(video) })
    const instagram = simulatedInstagram()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(store.json(REPORT).failed).toEqual([
      { id: IMAGE, error: 'a single-file post must be an image (.jpg), not a video: schedule a video as a reel' },
    ])
    expect(instagram.created()).toEqual([])
  })
})

describe('the content publishing limit', () => {
  it('is checked before each item; over it the item is postponed with `limit` and nothing is created', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!, IMAGE_ITEM!) })
    const instagram = simulatedInstagram({ quota: { usage: 49, total: 50 } })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch, vars: NO_SPACING })

    const report = store.json(REPORT)
    expect(report.published.map((outcome: { id: string }) => outcome.id)).toEqual([CAROUSEL])
    expect(report.postponed).toEqual([{ id: IMAGE, reason: 'limit' }])
    expect(instagram.created()).toHaveLength(3) // the carousel's only
    expect(instagram.calls.filter((call) => call.path === '/me/content_publishing_limit')).toHaveLength(2)
  })
})

describe('published.json', () => {
  it('gets each outcome right after its item, before the next one starts', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!, IMAGE_ITEM!) })
    const seen: string[][] = []
    const instagram = simulatedInstagram({
      onCall: (call) => {
        if (call.method === 'POST' && call.params.image_url === IMAGE_ITEM!.files[0])
          seen.push(Object.keys(store.json('published.json')?.items ?? {}))
      },
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch, vars: NO_SPACING })

    expect(seen).toEqual([[CAROUSEL]])
    expect(Object.keys(store.json('published.json').items)).toEqual([CAROUSEL, IMAGE])
  })

  it('in the legacy form keeps its outcomes and is written in version 1', async () => {
    const store = memoryBucket({
      'manifest.json': queue(IMAGE_ITEM!),
      'published.json': { 'an-older-item': { media: '10000000000000009' } },
    })
    const instagram = simulatedInstagram()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(store.json('published.json')).toEqual({
      version: 1,
      items: {
        'an-older-item': { media: '10000000000000009' },
        [IMAGE]: { media: instagram.profile[0]!.id, permalink: instagram.profile[0]!.permalink },
      },
    })
  })

  it('that cannot be written stops the round after the item, with a warning', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!, IMAGE_ITEM!) })
    const bucket = {
      ...store.bucket,
      put: async (key: string, value: string) => {
        if (key === 'published.json') throw new Error('R2 is unavailable')
        return store.bucket.put(key, value)
      },
    }
    const instagram = simulatedInstagram()

    await runCron(NOW, bucket, undefined, { fetch: instagram.fetch })

    const report = store.json(REPORT)
    expect(report.published.map((outcome: { id: string }) => outcome.id)).toEqual([CAROUSEL])
    expect(report.warnings).toEqual([`${CAROUSEL}: published.json could not be written, the round stopped: R2 is unavailable`])
    expect(instagram.created()).toHaveLength(3) // nothing for the image
  })
})

describe('the duplicate guard', () => {
  const onProfile = (caption: string, timestamp: string, type: 'FEED' | 'REELS' = 'FEED', id = '17800000000000077') => ({
    id,
    caption,
    media_product_type: type,
    timestamp,
    permalink: `https://www.instagram.com/p/${id}/`,
  })

  it('finds an item already on the profile: same caption, feed, after its `at`; recorded, not published again', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const instagram = simulatedInstagram({ profile: [onProfile(IMAGE_ITEM!.caption, '2027-01-14T09:15:40+0000')] })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    const found = { media: '17800000000000077', permalink: 'https://www.instagram.com/p/17800000000000077/' }
    expect(instagram.created()).toEqual([])
    expect(store.json(REPORT).already).toEqual([{ id: IMAGE, ...found }])
    expect(store.json('published.json').items).toEqual({ [IMAGE]: found })
  })

  it.each([
    ['published before the item’s `at`', onProfile(IMAGE_ITEM!.caption, '2027-01-14T09:14:59+0000')],
    ['a reel with the same caption', onProfile(IMAGE_ITEM!.caption, '2027-01-14T09:20:00+0000', 'REELS')],
    ['another caption', onProfile('The first ferry of the day.', '2027-01-14T09:20:00+0000')],
  ])('does not take %s for the item', async (_, media) => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const instagram = simulatedInstagram({ profile: [media] })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch, vars: NO_SPACING })

    expect(store.json(REPORT).already).toEqual([])
    expect(store.json(REPORT).published).toHaveLength(1)
  })

  it('looks only within the item’s window: a media from the next due item with the same caption and type is not its', async () => {
    // Two images with one caption, at 09:15 and 09:45; the profile has one, at 09:50: the second item's.
    const later = { ...IMAGE_ITEM!, id: '2027-01-13-river-ferry-again-post', at: '2027-01-14T09:45:00Z' }
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!, later) })
    const instagram = simulatedInstagram({ profile: [onProfile(IMAGE_ITEM!.caption, '2027-01-14T09:50:00+0000')] })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch, vars: NO_SPACING })

    const report = store.json(REPORT)
    expect(report.published.map((outcome: { id: string }) => outcome.id)).toEqual([IMAGE])
    expect(report.already).toEqual([{ id: later.id, media: '17800000000000077', permalink: 'https://www.instagram.com/p/17800000000000077/' }])
    expect(instagram.published()).toHaveLength(1)
  })

  it('never takes a media recorded for another item, even with the same caption', async () => {
    const store = memoryBucket({
      'manifest.json': queue(IMAGE_ITEM!),
      'published.json': { version: 1, items: { 'the-same-text-last-week': { media: '17800000000000077' } } },
    })
    const instagram = simulatedInstagram({ profile: [onProfile(IMAGE_ITEM!.caption, '2027-01-14T09:20:00+0000')] })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch, vars: NO_SPACING })

    expect(store.json(REPORT).already).toEqual([])
    expect(store.json(REPORT).published).toHaveLength(1)
  })

  it('reads older pages of the profile back to the earliest due item', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const newer = Array.from({ length: 4 }, (_, index) =>
      onProfile(`another post ${index}`, '2027-01-14T09:50:00+0000', 'FEED', `1780000000000010${index}`),
    )
    const instagram = simulatedInstagram({
      pageSize: 2,
      profile: [...newer, onProfile(IMAGE_ITEM!.caption, '2027-01-14T09:16:00+0000')],
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(store.json(REPORT).already).toHaveLength(1)
    expect(instagram.calls.filter((call) => call.path === '/me/media' && call.method === 'GET')).toHaveLength(3)
  })

  it('that cannot read the profile publishes nothing: every post fails for the round', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!, IMAGE_ITEM!) })
    const instagram = simulatedInstagram({
      fail: (call) => (call.path === '/me/media' && call.method === 'GET' ? 'Please retry your request later.' : null),
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    const error = 'reading the profile media: 400: Please retry your request later., code 100'
    expect(store.json(REPORT).failed).toEqual([
      { id: CAROUSEL, error },
      { id: IMAGE, error },
    ])
    expect(instagram.created()).toEqual([])
  })
})

describe('a failure', () => {
  it('fails the item for the round with its reason; the next round retries with new containers', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    let failing = true
    const instagram = simulatedInstagram({
      fail: (call) => (failing && call.path === '/me/media_publish' ? 'Media ID is not available' : null),
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(store.json(REPORT).failed).toEqual([{ id: IMAGE, error: 'publishing: 400: Media ID is not available, code 100' }])
    expect(store.objects.has('published.json')).toBe(false)

    failing = false
    await runCron('2027-01-14T10:15:00Z', store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toHaveLength(2)
    expect(instagram.published().map((call) => call.params.creation_id)).toEqual(['c1', 'c2'])
    expect(Object.keys(store.json('published.json').items)).toEqual([IMAGE])
  })

  it('of one item does not stop the next', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!, IMAGE_ITEM!) })
    const instagram = simulatedInstagram({
      fail: (call) => (call.params.image_url === CAROUSEL_ITEM!.files[0] ? 'Only photo or video can be accepted as media type.' : null),
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    const report = store.json(REPORT)
    expect(report.failed).toEqual([
      {
        id: CAROUSEL,
        error: 'creating the container of carousel image 1: 400: Only photo or video can be accepted as media type., code 100',
      },
    ])
    expect(report.published.map((outcome: { id: string }) => outcome.id)).toEqual([IMAGE])
  })

  it('never shows the token', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const instagram = simulatedInstagram({ fail: (call) => (call.path === '/me/media' ? `bad token ${TEST_SECRET}` : null) })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(JSON.stringify(store.json(REPORT))).not.toContain(TEST_SECRET)
  })

  it('without a token fails every post for the round', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const instagram = simulatedInstagram()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch, seed: undefined })

    expect(store.json(REPORT).failed).toEqual([{ id: IMAGE, error: 'no Instagram token' }])
    expect(instagram.calls).toEqual([])
  })
})
