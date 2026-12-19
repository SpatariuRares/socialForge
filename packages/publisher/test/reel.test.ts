// Publishing reels across rounds, through the Worker as deployed, against a
// simulated Graph API (test/instagram.ts). No request ever reaches Meta.
import { describe, expect, it } from 'vitest'

import containersNoCreated from '../../../contracts/queue/examples/invalid/containers-no-created.json'
import containersUnknownVersion from '../../../contracts/queue/examples/invalid/containers-unknown-version.json'
import containers from '../../../contracts/queue/examples/valid/containers.json'
import manifest from '../../../contracts/queue/examples/valid/manifest.json'
import { simulatedInstagram, type InstagramOptions } from './instagram'
import { memoryBucket, runCron } from './support'

const [REEL_ITEM, , IMAGE_ITEM] = manifest.items
const REEL = REEL_ITEM!.id // 1 video, at 11:30Z on 12 January
const NOW = '2027-01-14T10:00:00Z'
const LATER = '2027-01-14T10:15:00Z'
const reportOf = (store: ReturnType<typeof memoryBucket>, at: string) =>
  store.json(`reports/${new Date(at).toISOString()}.json`)

const queue = (...items: (typeof manifest.items)[number][]) => ({ version: 1, items: items.length ? items : [REEL_ITEM!] })

describe('a reel, first round', () => {
  it('creates the REELS container, writes it to containers.json before anything else, and is postponed with `processing`', async () => {
    const store = memoryBucket({ 'manifest.json': queue(REEL_ITEM!, IMAGE_ITEM!) })
    // Every call after the creation, and whether containers.json held the container by then.
    const afterCreation: boolean[] = []
    const instagram = simulatedInstagram({
      onCall: () => {
        if (instagram.created().length > 0 && instagram.calls.at(-1)!.params.media_type !== 'REELS')
          afterCreation.push(store.objects.has('containers.json'))
      },
    })

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()[0]).toEqual({
      media_type: 'REELS',
      video_url: REEL_ITEM!.files[0],
      caption: REEL_ITEM!.caption,
      share_to_feed: 'true',
    })
    expect(store.json('containers.json')).toEqual({
      version: 1,
      items: { [REEL]: { container: 'c1', created: '2027-01-14T10:00:00.000Z' } },
    })
    expect(afterCreation.length).toBeGreaterThan(0)
    expect(afterCreation.every(Boolean)).toBe(true)
    // The reel waits; the image due after it is published in the same round.
    expect(instagram.published().map((call) => call.params.creation_id)).toEqual(['c2'])
    expect(reportOf(store, NOW).postponed).toEqual([{ id: REEL, reason: 'processing' }])
    expect(Object.keys(store.json('published.json').items)).toEqual([IMAGE_ITEM!.id])
  })
})

/** Two rounds: the first creates the container (c1), the second runs at `second` with `status`. */
async function secondRound(
  status: NonNullable<InstagramOptions['status']>,
  second = LATER,
  options: InstagramOptions = {},
) {
  const store = memoryBucket({ 'manifest.json': queue() })
  let round = 0
  const instagram = simulatedInstagram({ ...options, status: (container, poll) => (round === 0 ? 'IN_PROGRESS' : status(container, poll)) })
  await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })
  round = 1
  const from = instagram.calls.length
  await runCron(second, store.bucket, undefined, { fetch: instagram.fetch })
  return { store, instagram, calls: instagram.calls.slice(from), report: reportOf(store, second) }
}

const CONTAINER = { container: 'c1', created: '2027-01-14T10:00:00.000Z' }

describe('a reel, later rounds', () => {
  it('FINISHED: the limit is checked, the container published, the outcome recorded and the container dropped', async () => {
    const { store, instagram, calls, report } = await secondRound(() => 'FINISHED')

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /me/media',
      'GET /c1',
      'GET /me/content_publishing_limit',
      'POST /me/media_publish',
      `GET /${instagram.profile[0]!.id}`,
    ])
    expect(calls[1]!.params).toEqual({ fields: 'status_code,status' })
    expect(instagram.created()).toHaveLength(1)
    expect(instagram.published().map((call) => call.params)).toEqual([{ creation_id: 'c1' }])
    const media = instagram.profile[0]!
    expect(media.media_product_type).toBe('REELS')
    expect(report.published).toEqual([{ id: REEL, media: media.id, permalink: media.permalink }])
    expect(store.json('published.json').items).toEqual({ [REEL]: { media: media.id, permalink: media.permalink } })
    expect(store.json('containers.json')).toEqual({ version: 1, items: {} })
  })

  it('FINISHED but over the limit: postponed with `limit`, the container kept', async () => {
    const { store, instagram, report } = await secondRound(() => 'FINISHED', LATER, { quota: { usage: 50, total: 50 } })

    expect(report.postponed).toEqual([{ id: REEL, reason: 'limit' }])
    expect(instagram.published()).toEqual([])
    expect(store.json('containers.json').items).toEqual({ [REEL]: CONTAINER })
  })

  it('IN_PROGRESS for less than 24 hours: postponed with `processing`, no new container', async () => {
    const { store, instagram, report } = await secondRound(() => 'IN_PROGRESS', '2027-01-15T09:45:00Z')

    expect(report.postponed).toEqual([{ id: REEL, reason: 'processing' }])
    expect(instagram.created()).toHaveLength(1)
    expect(store.json('containers.json').items).toEqual({ [REEL]: CONTAINER })
  })

  it('IN_PROGRESS for 24 hours: failed and the container dropped; the next round creates a new one', async () => {
    const { store, instagram, report } = await secondRound(() => 'IN_PROGRESS', '2027-01-15T10:00:00Z')

    expect(report.failed).toEqual([{ id: REEL, error: 'reel container c1 still in progress after 24 hours, dropped' }])
    expect(store.json('containers.json').items).toEqual({})
    expect(instagram.published()).toEqual([])

    await runCron('2027-01-15T10:15:00Z', store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toHaveLength(2)
    expect(store.json('containers.json').items).toEqual({ [REEL]: { container: 'c2', created: '2027-01-15T10:15:00.000Z' } })
  })

  it.each([
    ['ERROR', 'reel container c1 has status ERROR: Error: the video could not be processed, dropped'],
    ['EXPIRED', 'reel container c1 has status EXPIRED, dropped'],
  ] as const)('%s: failed with the reason and the container dropped', async (status, error) => {
    const { store, instagram, report } = await secondRound(() => status)

    expect(report.failed).toEqual([{ id: REEL, error }])
    expect(store.json('containers.json').items).toEqual({})
    expect(instagram.published()).toEqual([])
  })

  it('PUBLISHED with the reel not on the profile: failed and the container kept, never published', async () => {
    const { store, instagram, report } = await secondRound(() => 'PUBLISHED')
    const error =
      'reel container c1 has status PUBLISHED and the reel is not on the profile: kept, never published again; check it on Instagram'

    expect(report.failed).toEqual([{ id: REEL, error, reason: 'container-kept' }])
    expect(store.json('containers.json').items).toEqual({ [REEL]: CONTAINER })

    await runCron('2027-01-14T10:30:00Z', store.bucket, undefined, { fetch: instagram.fetch })

    expect(reportOf(store, '2027-01-14T10:30:00Z').failed).toEqual([{ id: REEL, error, reason: 'container-kept' }])
    expect(store.json('containers.json').items).toEqual({ [REEL]: CONTAINER })
    expect(instagram.created()).toHaveLength(1)
    expect(instagram.published()).toEqual([])
  })

  it('whose status cannot be read: failed for the round, the container kept and read again next round', async () => {
    let failing = true
    const { store, instagram, report } = await secondRound(() => 'FINISHED', LATER, {
      fail: (call) => (failing && call.path === '/c1' ? 'Please retry your request later.' : null),
    })

    expect(report.failed).toEqual([
      { id: REEL, error: 'reading the reel container status: 400: Please retry your request later., code 100' },
    ])
    expect(store.json('containers.json').items).toEqual({ [REEL]: CONTAINER })

    failing = false
    await runCron('2027-01-14T10:30:00Z', store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toHaveLength(1)
    expect(instagram.published().map((call) => call.params.creation_id)).toEqual(['c1'])
  })

  it('whose publishing fails: failed for the round, the same container published next round', async () => {
    let failing = true
    const { store, instagram, report } = await secondRound(() => 'FINISHED', LATER, {
      fail: (call) => (failing && call.path === '/me/media_publish' ? 'Media ID is not available' : null),
    })

    expect(report.failed).toEqual([{ id: REEL, error: 'publishing: 400: Media ID is not available, code 100' }])
    expect(store.json('containers.json').items).toEqual({ [REEL]: CONTAINER })

    failing = false
    await runCron('2027-01-14T10:30:00Z', store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toHaveLength(1)
    expect(Object.keys(store.json('published.json').items)).toEqual([REEL])
  })
})

describe('a reel interrupted between publishing and recording', () => {
  /** Round 1 creates, round 2 publishes but cannot write published.json. */
  async function interrupted() {
    const store = memoryBucket({ 'manifest.json': queue() })
    let broken = false
    const bucket = {
      ...store.bucket,
      put: async (key: string, value: string) => {
        if (broken && key === 'published.json') throw new Error('R2 is unavailable')
        return store.bucket.put(key, value)
      },
    }
    let ready = false
    const instagram = simulatedInstagram({ status: () => (ready ? 'FINISHED' : 'IN_PROGRESS') })
    await runCron(NOW, bucket, undefined, { fetch: instagram.fetch })
    ready = true
    broken = true
    await runCron(LATER, bucket, undefined, { fetch: instagram.fetch })
    broken = false
    expect(reportOf(store, LATER).warnings).toEqual([
      `${REEL}: published.json could not be written, the round stopped: R2 is unavailable`,
    ])
    expect(store.objects.has('published.json')).toBe(false)
    return { store, instagram }
  }

  it('is found on the profile next round: recorded as already, the container dropped, published once', async () => {
    const { store, instagram } = await interrupted()

    await runCron('2027-01-14T10:30:00Z', store.bucket, undefined, { fetch: instagram.fetch })

    const media = instagram.profile[0]!
    expect(reportOf(store, '2027-01-14T10:30:00Z').already).toEqual([{ id: REEL, media: media.id, permalink: media.permalink }])
    expect(store.json('published.json').items).toEqual({ [REEL]: { media: media.id, permalink: media.permalink } })
    expect(store.json('containers.json').items).toEqual({})
    expect(instagram.published()).toHaveLength(1)
    expect(instagram.created()).toHaveLength(1)
  })

  it('not found on the profile: the PUBLISHED container fails the item and is never published again', async () => {
    const { store, instagram } = await interrupted()
    instagram.profile.splice(0) // the profile does not show it (yet)

    await runCron('2027-01-14T10:30:00Z', store.bucket, undefined, { fetch: instagram.fetch })

    expect(reportOf(store, '2027-01-14T10:30:00Z').failed).toEqual([
      {
        id: REEL,
        error:
          'reel container c1 has status PUBLISHED and the reel is not on the profile: kept, never published again; check it on Instagram',
        reason: 'container-kept',
      },
    ])
    expect(instagram.published()).toHaveLength(1)
    expect(instagram.created()).toHaveLength(1)
  })
})

describe('containers.json', () => {
  it.each([
    ['not JSON', '{ "version": 1,', 'containers.json is not valid JSON: left as it is, no reel published'],
    [
      'an unknown version',
      JSON.stringify(containersUnknownVersion),
      'containers.json has version 2, the publisher reads version 1: left as it is, no reel published',
    ],
    [
      'a container without `created`',
      JSON.stringify(containersNoCreated),
      'containers.json has a container without an id or a creation time: left as it is, no reel published',
    ],
  ])('with %s is never overwritten and is reported; the reel fails, posts go on', async (_, text, error) => {
    const store = memoryBucket({ 'manifest.json': queue(REEL_ITEM!, IMAGE_ITEM!), 'containers.json': text })
    const instagram = simulatedInstagram()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(store.objects.get('containers.json')).toBe(text)
    expect(reportOf(store, NOW).failed).toEqual([{ id: REEL, error }])
    expect(reportOf(store, NOW).warnings).toEqual([error])
    expect(instagram.created()).toEqual([{ image_url: IMAGE_ITEM!.files[0], caption: IMAGE_ITEM!.caption }])
    expect(reportOf(store, NOW).published).toHaveLength(1)
  })

  it('that cannot be written after the creation fails the reel: nothing else is done with that container', async () => {
    const store = memoryBucket({ 'manifest.json': queue() })
    const bucket = {
      ...store.bucket,
      put: async (key: string, value: string) => {
        if (key === 'containers.json') throw new Error('R2 is unavailable')
        return store.bucket.put(key, value)
      },
    }
    const instagram = simulatedInstagram()

    await runCron(NOW, bucket, undefined, { fetch: instagram.fetch })

    expect(reportOf(store, NOW).failed).toEqual([{ id: REEL, error: 'writing containers.json: R2 is unavailable' }])
    expect(instagram.calls.map((call) => `${call.method} ${call.path}`)).toEqual(['GET /me/media', 'POST /me/media'])
  })

  it('is matched with the contract example: its reel is read, not created again', async () => {
    const store = memoryBucket({ 'manifest.json': queue(), 'containers.json': containers })
    const instagram = simulatedInstagram()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    // The example's container is not one the simulator knows: the status read fails, nothing is created.
    expect(instagram.created()).toEqual([])
    expect(instagram.calls.map((call) => call.path)).toContain('/20000000000000001')
    expect(store.json('containers.json')).toEqual(containers)
  })
})

describe('an unreadable published.json', () => {
  it('with a reel due: no container is created and containers.json is not touched', async () => {
    const store = memoryBucket({ 'manifest.json': queue(), 'published.json': '{ not json' })
    const instagram = simulatedInstagram()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toEqual([])
    expect(store.objects.has('containers.json')).toBe(false)
    expect(store.objects.get('published.json')).toBe('{ not json')
    expect(reportOf(store, NOW).error).toBe('published.json is not valid JSON: left as it is, nothing published')
  })
})
