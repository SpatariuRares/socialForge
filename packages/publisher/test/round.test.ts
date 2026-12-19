import { describe, expect, it, vi } from 'vitest'

import containersUnknownVersion from '../../../contracts/queue/examples/invalid/containers-unknown-version.json'
import invalidItems from '../../../contracts/queue/examples/invalid/manifest-invalid-items.json'
import itemsNotAList from '../../../contracts/queue/examples/invalid/manifest-items-not-a-list.json'
import noVersion from '../../../contracts/queue/examples/invalid/manifest-no-version.json'
import unknownVersion from '../../../contracts/queue/examples/invalid/manifest-unknown-version.json'
import publishedNoMedia from '../../../contracts/queue/examples/invalid/published-no-media.json'
import publishedUnknownVersion from '../../../contracts/queue/examples/invalid/published-unknown-version.json'
import manifest from '../../../contracts/queue/examples/valid/manifest.json'
import legacy from '../../../contracts/queue/examples/valid/published.legacy.json'
import published from '../../../contracts/queue/examples/valid/published.json'
import type { RoundOutcome } from '../src/report'
import type { PublishDue } from '../src/round'
import { memoryBucket, runCron, TEST_SECRET } from './support'

const REEL = '2027-01-11-corner-bakery-reel' // at 11:30Z on 12 January
const POST = '2027-01-11-corner-bakery-post' // at 17:30Z on 12 January
const FERRY = '2027-01-13-river-ferry-post' // at 09:15Z on 14 January
const LATER = '2027-01-14T10:00:00Z'

const nothing = (): RoundOutcome => ({ published: [], already: [], postponed: [], failed: [] })
const spy = (outcome = nothing()) => vi.fn<PublishDue>(async () => outcome)
const handed = (publishDue: ReturnType<typeof spy>) =>
  publishDue.mock.calls.map(([due]) => due.map((item) => item.id))

describe('the items due', () => {
  it('are the items with `at` <= now and no outcome', async () => {
    const { bucket } = memoryBucket({ 'manifest.json': manifest, 'published.json': published })
    const publishDue = spy()
    await runCron(LATER, bucket, publishDue)
    expect(handed(publishDue)).toEqual([[FERRY]])
  })

  it('come in order of `at`, whatever the offset or the manifest order', async () => {
    const { bucket } = memoryBucket({
      'manifest.json': { ...manifest, items: [...manifest.items].reverse() },
    })
    const publishDue = spy()
    await runCron(LATER, bucket, publishDue)
    expect(handed(publishDue)).toEqual([[REEL, POST, FERRY]])
  })

  it('include an item due at the round instant and leave the later ones', async () => {
    const { bucket } = memoryBucket({ 'manifest.json': manifest })
    const publishDue = spy()
    await runCron('2027-01-12T11:30:00Z', bucket, publishDue)
    expect(handed(publishDue)).toEqual([[REEL]])
  })

  it('are read with the legacy published.json too', async () => {
    const { bucket } = memoryBucket({ 'manifest.json': manifest, 'published.json': legacy })
    const publishDue = spy()
    await runCron(LATER, bucket, publishDue)
    expect(handed(publishDue)).toEqual([[FERRY]])
  })

  it('reach publishing with the round instant', async () => {
    const { bucket } = memoryBucket({ 'manifest.json': manifest })
    const publishDue = spy()
    await runCron(LATER, bucket, publishDue)
    expect(publishDue.mock.calls[0]![1]).toEqual({ now: new Date(LATER), token: TEST_SECRET })
  })
})

describe('an empty round', () => {
  it('writes no report when nothing is due', async () => {
    const store = memoryBucket({ 'manifest.json': manifest, 'published.json': published })
    const publishDue = spy()
    await runCron('2027-01-13T12:00:00Z', store.bucket, publishDue)
    expect(publishDue).not.toHaveBeenCalled()
    expect(store.reports()).toEqual([])
  })

  it('writes no report when publishing did nothing', async () => {
    const store = memoryBucket({ 'manifest.json': manifest })
    await runCron(LATER, store.bucket) // the Worker as deployed: publishing is not there yet
    expect(store.reports()).toEqual([])
  })

  it('writes no report when there is no manifest yet', async () => {
    const store = memoryBucket()
    const publishDue = spy()
    await runCron(LATER, store.bucket, publishDue)
    expect(publishDue).not.toHaveBeenCalled()
    expect(store.reports()).toEqual([])
  })
})

describe('a round that did something', () => {
  it('writes reports/<at>.json with what publishing said', async () => {
    const store = memoryBucket({ 'manifest.json': manifest })
    const publishDue = spy({
      published: [{ id: REEL, media: '10000000000000001', permalink: 'https://www.instagram.com/reel/EXAMPLE1/' }],
      already: [],
      postponed: [{ id: POST, reason: 'spacing' }],
      failed: [{ id: FERRY, error: '400: Only photo or video can be accepted as media type.' }],
    })

    await runCron(LATER, store.bucket, publishDue)

    expect(store.reports()).toEqual(['reports/2027-01-14T10:00:00.000Z.json'])
    expect(store.json('reports/2027-01-14T10:00:00.000Z.json')).toEqual({
      version: 1,
      at: '2027-01-14T10:00:00.000Z',
      published: [{ id: REEL, media: '10000000000000001', permalink: 'https://www.instagram.com/reel/EXAMPLE1/' }],
      already: [],
      postponed: [{ id: POST, reason: 'spacing' }],
      failed: [{ id: FERRY, error: '400: Only photo or video can be accepted as media type.' }],
    })
  })
})

describe('a manifest the publisher cannot read', () => {
  const refused = [
    ['an unknown version', unknownVersion, 'manifest.json: version 2 is not supported, the publisher reads version 1'],
    ['no version', noVersion, 'manifest.json has no version, the publisher reads version 1'],
    ['items that are not a list', itemsNotAList, 'manifest.json: items is not a list'],
    ['text that is not JSON', '{"version": 1, "items": [', 'manifest.json is not valid JSON'],
  ] as const

  it.each(refused)('with %s stops the round and records the error', async (_, file, error) => {
    const store = memoryBucket({ 'manifest.json': file })
    const publishDue = spy()

    await runCron(LATER, store.bucket, publishDue)

    expect(publishDue).not.toHaveBeenCalled()
    expect(store.json('reports/2027-01-14T10:00:00.000Z.json')).toEqual({
      version: 1,
      at: '2027-01-14T10:00:00.000Z',
      error,
      published: [],
      already: [],
      postponed: [],
      failed: [],
    })
  })

  it('in a bucket that does not answer stops the round and records the error', async () => {
    const store = memoryBucket()
    const bucket = {
      ...store.bucket,
      get: async () => {
        throw new Error('R2 is unavailable')
      },
    }
    await runCron(LATER, bucket, spy())
    expect(store.json('reports/2027-01-14T10:00:00.000Z.json').error).toBe(
      'the round stopped: R2 is unavailable',
    )
  })

  it('skips invalid items with a warning and keeps the valid one', async () => {
    const store = memoryBucket({ 'manifest.json': invalidItems })
    const publishDue = spy()

    await runCron(LATER, store.bucket, publishDue)

    expect(handed(publishDue)).toEqual([['valid-reel']])
    expect(store.json('reports/2027-01-14T10:00:00.000Z.json').warnings).toEqual([
      'manifest.json: item 1 skipped, `at` is not a moment with its offset',
      'manifest.json: item 2 skipped, `at` is not a moment with its offset',
      'manifest.json: item 3 skipped, unknown kind',
      'manifest.json: item 4 skipped, files is not a list of 1 to 1 URLs',
      'manifest.json: item 5 skipped, name is not a string',
      'manifest.json: item 6 skipped, no id',
      'manifest.json: item 7 skipped, not an object',
    ])
  })
})

describe('an unreadable published.json', () => {
  it.each([
    ['an unknown version', publishedUnknownVersion, 'published.json has version 2, the publisher reads version 1: left as it is, nothing published'],
    ['text that is not JSON', '{', 'published.json is not valid JSON: left as it is, nothing published'],
    ['an outcome without media', publishedNoMedia, 'published.json has an outcome without media: left as it is, nothing published'],
  ] as const)('with %s stops publishing, is left as it is and records the error', async (_, file, error) => {
    const store = memoryBucket({ 'manifest.json': manifest, 'published.json': file })
    const publishDue = spy()

    await runCron(LATER, store.bucket, publishDue)

    expect(publishDue).not.toHaveBeenCalled()
    expect(store.objects.get('published.json')).toBe(
      typeof file === 'string' ? file : JSON.stringify(file),
    )
    expect(store.json('reports/2027-01-14T10:00:00.000Z.json')).toEqual({
      version: 1,
      at: '2027-01-14T10:00:00.000Z',
      error,
      published: [],
      already: [],
      postponed: [],
      failed: [],
    })
  })

  it('does not depend on containers.json, which this round never reads', async () => {
    const store = memoryBucket({ 'manifest.json': manifest, 'containers.json': containersUnknownVersion })
    await runCron(LATER, store.bucket)
    expect(store.reports()).toEqual([])
  })
})
