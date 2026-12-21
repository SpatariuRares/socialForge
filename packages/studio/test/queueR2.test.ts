import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { r2QueueSource } from '../server/publishing/sources/queue'
import type { R2Config } from '../server/publishing/scheduling/r2Store'
import { fakeS3, type FakeS3 } from './fakeS3'
import { queueContractDir } from './queueContract'
import { queueCalendarId } from '../shared/postIdentity'

const SECRET = 'test-secret-access-key-0123456789abcdef'
const config: R2Config = {
  accountId: 'testaccount',
  accessKeyId: 'test-access-key-id',
  secretAccessKey: SECRET,
  publicBucket: 'media',
  privateBucket: 'queue',
  publicUrl: 'https://media.example.org',
}

let s3: FakeS3

beforeEach(() => {
  s3 = fakeS3()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const example = (name: string) => readFile(join(queueContractDir, 'examples', name), 'utf8')
const now = () => new Date('2027-01-12T18:00:00.000Z')
const source = () => r2QueueSource(config, { fetch: s3.fetch, now })

const report = (at: string, body: Record<string, unknown>) =>
  JSON.stringify({ version: 1, at, published: [], already: [], postponed: [], failed: [], ...body })

describe('r2QueueSource', () => {
  it('reads manifest.json and published.json from the private bucket', async () => {
    s3.put('queue/manifest.json', await example('valid/manifest.json'))
    s3.put('queue/published.json', await example('valid/published.json'))

    const data = await source()()

    expect(data.problems).toBeUndefined()
    expect(data.posts.map((post) => [post.id, post.date, post.time, post.state])).toEqual([
      [queueCalendarId('2027-01-11-corner-bakery-reel'), '2027-01-12', '12:30', 'published'],
      [queueCalendarId('2027-01-11-corner-bakery-post'), '2027-01-12', '18:30', 'published'],
      [queueCalendarId('2027-01-13-river-ferry-post'), '2027-01-14', '09:15', 'queued'],
    ])
    expect(data.posts[0].published).toEqual({ media: '10000000000000001', permalink: 'https://www.instagram.com/reel/EXAMPLE1/' })
    expect(s3.requests.every((request) => request.bucket === 'queue')).toBe(true)
  })

  it('shows an empty queue when the bucket has no manifest yet', async () => {
    expect(await source()()).toEqual({ posts: [] })
  })

  it('marks queued items postponed or failed, with the reason of the latest round that mentions them', async () => {
    s3.put('queue/manifest.json', await example('valid/manifest.json'))
    s3.put(
      'queue/reports/2027-01-12T16:00:00.000Z.json',
      report('2027-01-12T16:00:00.000Z', {
        postponed: [{ id: '2027-01-13-river-ferry-post', reason: 'limit' }],
        failed: [{ id: '2027-01-11-corner-bakery-post', error: 'an older error' }],
      }),
    )
    s3.put(
      'queue/reports/2027-01-12T17:45:00.000Z.json',
      report('2027-01-12T17:45:00.000Z', {
        failed: [{ id: '2027-01-11-corner-bakery-post', error: '400: Only photo or video can be accepted as media type.' }],
        postponed: [{ id: '2027-01-11-corner-bakery-reel', reason: 'processing' }],
      }),
    )

    const posts = (await source()()).posts

    expect(posts.map((post) => [post.queueItem, post.state, post.lastRound])).toEqual([
      ['2027-01-11-corner-bakery-reel', 'queued', { status: 'postponed', reason: 'processing', at: '2027-01-12T17:45:00.000Z' }],
      [
        '2027-01-11-corner-bakery-post',
        'queued',
        { status: 'failed', error: '400: Only photo or video can be accepted as media type.', at: '2027-01-12T17:45:00.000Z' },
      ],
      ['2027-01-13-river-ferry-post', 'queued', { status: 'postponed', reason: 'limit', at: '2027-01-12T16:00:00.000Z' }],
    ])
  })

  it('reads every reason of the contract report example', async () => {
    const manifest = JSON.parse(await example('valid/manifest.json'))
    const ids = ['2027-01-11-corner-bakery-post', '2027-01-10-old-mill-reel', '2027-01-10-old-mill-post', '2027-01-09-night-market-post', '2027-01-08-tram-depot-post']
    manifest.items = ids.map((id) => ({ ...manifest.items[1], id }))
    s3.put('queue/manifest.json', JSON.stringify(manifest))
    s3.put('queue/reports/2027-01-12T17:45:00.000Z.json', await example('valid/report.json'))

    const rounds = (await source()()).posts.map((post) => [post.queueItem, post.lastRound?.status, post.lastRound && ('reason' in post.lastRound ? post.lastRound.reason : post.lastRound.error)])

    expect(rounds).toEqual([
      ['2027-01-11-corner-bakery-post', 'postponed', 'spacing'],
      ['2027-01-10-old-mill-reel', 'postponed', 'processing'],
      ['2027-01-10-old-mill-post', 'postponed', 'limit'],
      ['2027-01-09-night-market-post', 'postponed', 'quiet-hours'],
      ['2027-01-08-tram-depot-post', 'failed', '400: Only photo or video can be accepted as media type., subcode 2207026'],
    ])
  })

  it('reads the reason of a failure, and ignores one it does not know', async () => {
    const manifest = JSON.parse(await example('valid/manifest.json'))
    manifest.items = ['2027-01-07-river-walk-reel', '2027-01-11-corner-bakery-post'].map((id) => ({ ...manifest.items[1], id }))
    s3.put('queue/manifest.json', JSON.stringify(manifest))
    s3.put('queue/reports/2027-01-12T17:45:00.000Z.json', await example('valid/report.json'))
    s3.put('queue/reports/2027-01-12T23:30:00.000Z.json', await example('invalid/report-unknown-failure-reason.json'))

    const rounds = (await source()()).posts.map((post) => post.lastRound)

    expect(rounds).toEqual([
      {
        status: 'failed',
        error:
          'reel container 17900000000000007 has status PUBLISHED and the reel is not on the profile: kept, never published again; check it on Instagram',
        reason: 'container-kept',
        at: '2027-01-12T17:45:00.000Z',
      },
      { status: 'failed', error: 'the container failed', at: '2027-01-12T23:30:00.000Z' },
    ])
  })

  it('reads only the reports of the last 48 hours, and never an item published since', async () => {
    s3.put('queue/manifest.json', await example('valid/manifest.json'))
    s3.put('queue/published.json', await example('valid/published.json'))
    s3.put(
      'queue/reports/2027-01-10T17:00:00.000Z.json',
      report('2027-01-10T17:00:00.000Z', { failed: [{ id: '2027-01-13-river-ferry-post', error: 'too old to show' }] }),
    )
    s3.put(
      'queue/reports/2027-01-12T09:00:00.000Z.json',
      report('2027-01-12T09:00:00.000Z', { failed: [{ id: '2027-01-11-corner-bakery-reel', error: 'failed before it was published' }] }),
    )

    const posts = (await source()()).posts

    expect(posts.map((post) => post.lastRound)).toEqual([undefined, undefined, undefined])
    expect(s3.requests.some((request) => request.key === 'reports/2027-01-10T17:00:00.000Z.json')).toBe(false)
  })

  it('reports an unreadable round report as a problem and keeps the others', async () => {
    s3.put('queue/manifest.json', await example('valid/manifest.json'))
    s3.put('queue/reports/2027-01-12T16:00:00.000Z.json', await example('invalid/report-unknown-version.json'))
    s3.put(
      'queue/reports/2027-01-12T17:00:00.000Z.json',
      report('2027-01-12T17:00:00.000Z', { postponed: [{ id: '2027-01-13-river-ferry-post', reason: 'spacing' }] }),
    )

    const data = await source()()

    expect(data.posts[2].lastRound).toEqual({ status: 'postponed', reason: 'spacing', at: '2027-01-12T17:00:00.000Z' })
    expect(data.problems).toEqual([
      { source: 'queue', path: 'queue/reports/2027-01-12T16:00:00.000Z.json', message: 'round report: version 2 is not supported, Studio reads version 1' },
    ])
  })

  it('shows an R2 error as a problem, never crashes and never leaks the credentials', async () => {
    s3.failNext('GET', 'queue/manifest.json', 500)

    const data = await source()()

    expect(data.posts).toEqual([])
    expect(data.problems).toHaveLength(1)
    expect(data.problems?.[0]).toMatchObject({ source: 'queue', path: 'queue/manifest.json' })
    expect(data.problems?.[0].message).toMatch(/500/)
    expect(JSON.stringify(data)).not.toContain(SECRET)
    expect(JSON.stringify(data)).not.toContain(config.accessKeyId)
  })

  it('never leaks the credentials when the request itself fails', async () => {
    const failing = r2QueueSource(config, {
      now,
      fetch: async (request) => {
        throw new Error(`connect failed for ${request.headers.get('authorization')} ${SECRET}`)
      },
    })

    const data = await failing()

    expect(data.posts).toEqual([])
    expect(data.problems).toHaveLength(1)
    expect(JSON.stringify(data)).not.toContain(SECRET)
    expect(JSON.stringify(data)).not.toContain(config.accessKeyId)
    expect(JSON.stringify(data)).not.toMatch(/Signature=[0-9a-f]/)
  })

  it('shows a manifest of an unknown version as a problem', async () => {
    s3.put('queue/manifest.json', await example('invalid/manifest-unknown-version.json'))

    expect(await source()()).toEqual({
      posts: [],
      problems: [
        {
          source: 'queue',
          path: 'queue/manifest.json',
          message: 'queue manifest.json: version 2 is not supported, Studio reads version 1',
        },
      ],
    })
  })

  it('lists the reports across pages and reads at most the 50 most recent', async () => {
    s3.put('queue/manifest.json', await example('valid/manifest.json'))
    s3.listPageSize = 7
    for (let minute = 0; minute < 60; minute++) {
      const at = new Date(Date.parse('2027-01-12T16:00:00.000Z') + minute * 60_000).toISOString()
      const id = minute === 0 ? '2027-01-13-river-ferry-post' : 'another-item'
      s3.put(`queue/reports/${at}.json`, report(at, { failed: [{ id, error: `round ${minute}` }] }))
    }

    const posts = (await source()()).posts

    expect(posts[2].lastRound).toBeUndefined()
    const read = s3.requests.filter((request) => request.key.startsWith('reports/'))
    expect(read).toHaveLength(50)
    expect(read.map((request) => request.key)).not.toContain('reports/2027-01-12T16:09:00.000Z.json')
    expect(read.map((request) => request.key)).toContain('reports/2027-01-12T16:10:00.000Z.json')
  })

  it('shows a report listing error as a problem and still shows the queue', async () => {
    s3.put('queue/manifest.json', await example('valid/manifest.json'))
    s3.failNext('GET', 'queue/', 503)

    const data = await source()()

    expect(data.posts).toHaveLength(3)
    expect(data.problems).toEqual([{ source: 'queue', path: 'queue/reports/', message: 'R2 LIST queue/reports/ failed: 503 InternalError' }])
  })
})
