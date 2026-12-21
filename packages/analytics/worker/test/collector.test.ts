import { describe, expect, it } from 'vitest'
import { memoryBucket, runCollector, simulatedInsights, TEST_TOKEN, tokenFile } from './support'

const FOLLOW = 'analytics/follow.json'
const readingsOf = (id: string) => `analytics/readings/${id}.json`

/** Published at 08:15 on 1 Dec 2026 (UTC). */
const carousel = { post: 'published/2026-12-01-bitter-lesson', format: 'carousel', id: '17900000001', published: '2026-12-01T09:15:00+01:00' }

const follow = (...posts: object[]) => ({ version: 1, posts })

const FEED_METRICS = ['views', 'reach', 'saved', 'shares', 'likes', 'comments', 'total_interactions', 'follows', 'profile_visits']

describe('the collector reads a followed carousel at days 2, 7 and 28', () => {
  it('takes the day 2 reading in the day 2 window, timed from the publication, with at, age_days and the feed metrics', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(carousel) })
    const api = simulatedInsights({ values: { '17900000001': { views: 1200, reach: 950, saved: 0, shares: 18, likes: 77, comments: 4 } } })

    await runCollector('2026-12-03T09:15:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toEqual([{ media: '17900000001', metrics: FEED_METRICS, token: TEST_TOKEN }])
    expect(store.json(readingsOf('17900000001'))).toEqual({
      version: 1,
      id: '17900000001',
      format: 'carousel',
      published: '2026-12-01T09:15:00+01:00',
      readings: {
        '2': {
          at: '2026-12-03T09:15:00.000Z',
          age_days: 2.04,
          // A real zero is kept; a metric Meta left out is null.
          metrics: { views: 1200, reach: 950, saved: 0, shares: 18, likes: 77, comments: 4, total_interactions: null, follows: null, profile_visits: null },
        },
      },
    })
  })

  it('takes day 7 and day 28 in their windows and keeps the day 2 reading as it was', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(carousel) })
    let views = 100
    const api = simulatedInsights({ answer: () => ({ status: 200, body: { data: [{ name: 'views', values: [{ value: views }] }] } }) })

    await runCollector('2026-12-03T10:00:00Z', { QUEUE: store.bucket }, api.fetch)
    views = 700
    await runCollector('2026-12-08T20:00:00Z', { QUEUE: store.bucket }, api.fetch)
    views = 2800
    await runCollector('2026-12-29T08:15:00Z', { QUEUE: store.bucket }, api.fetch)

    const { readings } = store.json(readingsOf('17900000001'))
    expect(Object.keys(readings)).toEqual(['2', '7', '28'])
    expect([readings['2'].at, readings['2'].age_days, readings['2'].metrics.views]).toEqual(['2026-12-03T10:00:00.000Z', 2.07, 100])
    expect([readings['7'].at, readings['7'].age_days, readings['7'].metrics.views]).toEqual(['2026-12-08T20:00:00.000Z', 7.48, 700])
    expect([readings['28'].at, readings['28'].age_days, readings['28'].metrics.views]).toEqual(['2026-12-29T08:15:00.000Z', 28, 2800])
  })

  it.each([
    ['before day 2', '2026-12-03T08:14:00Z'],
    ['after the day 2 window', '2026-12-04T08:15:00Z'],
    ['between day 7 and day 28', '2026-12-15T12:00:00Z'],
    ['after day 28', '2026-12-30T08:15:00Z'],
  ])('takes no reading %s: a missed checkpoint is never filled with a later reading', async (_case, at) => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(carousel) })
    const api = simulatedInsights({ values: { '17900000001': { views: 5 } } })

    await runCollector(at, { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toEqual([])
    expect(store.objects.has(readingsOf('17900000001'))).toBe(false)
  })

  it('takes a checkpoint once: a second run in the same window neither calls Instagram nor overwrites the reading', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(carousel) })
    const api = simulatedInsights({ values: { '17900000001': { views: 10 } } })
    await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)
    const first = store.objects.get(readingsOf('17900000001'))

    await runCollector('2026-12-03T10:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toHaveLength(1)
    expect(store.objects.get(readingsOf('17900000001'))).toBe(first)
    expect(store.puts).toEqual([readingsOf('17900000001')])
  })

  it('stores no reading while Instagram has no data yet, and takes it in a later run of the same window', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(carousel) })
    const values: Record<string, Record<string, number>> = {}
    const api = simulatedInsights({ values })

    await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)
    expect(store.objects.has(readingsOf('17900000001'))).toBe(false)

    values['17900000001'] = { views: 0, reach: 0 }
    await runCollector('2026-12-03T10:00:00Z', { QUEUE: store.bucket }, api.fetch)
    expect(store.json(readingsOf('17900000001')).readings['2'].metrics).toMatchObject({ views: 0, reach: 0, saved: null })
  })

  it('asks again without a metric Instagram refuses for the media, and keeps it null', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(carousel) })
    const api = simulatedInsights({
      values: { '17900000001': { views: 9, reach: 8 } },
      answer: (call) =>
        call.metrics.includes('follows')
          ? { status: 400, body: { error: { message: '(#100) The Media Insights API does not support the follows metric for this media product type', type: 'OAuthException', code: 100 } } }
          : undefined,
    })

    await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls.map((call) => call.metrics.includes('follows'))).toEqual([true, false])
    expect(store.json(readingsOf('17900000001')).readings['2'].metrics).toMatchObject({ views: 9, reach: 8, follows: null })
  })

  it('follows only carousels for now: a reel in the follow list is not read', async () => {
    const reel = { post: 'published/2026-12-01-harbour', format: 'reel', id: '17900000002', published: '2026-12-01T08:15:00Z' }
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(reel) })
    const api = simulatedInsights({ values: { '17900000002': { views: 1 } } })

    await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toEqual([])
  })
})

describe('the reading schedule the follow list names', () => {
  /** A carousel published at 08:15 UTC on 1 Dec 2026. */
  const post = { ...carousel, published: '2026-12-01T08:15:00Z' }
  const scheduled = (schedule: string | undefined) => ({ version: 1, ...(schedule && { schedule }), posts: [post] })
  const days = ['2026-12-02T09:00:00Z', '2026-12-03T09:00:00Z', '2026-12-04T09:00:00Z', '2026-12-08T09:00:00Z', '2026-12-29T09:00:00Z']

  it.each([
    ['24h/72h/7d (1-3-7)', '1-3-7', ['1', '3', '7']],
    ['2/7/28 (2-7-28)', '2-7-28', ['2', '7', '28']],
    ['2/7/28 when the list names none, as before', undefined, ['2', '7', '28']],
  ])('reads at the checkpoints of %s and at no other day', async (_name, schedule, expected) => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: scheduled(schedule) })
    const api = simulatedInsights({ values: { '17900000001': { views: 5 } } })

    for (const at of days) await runCollector(at, { QUEUE: store.bucket }, api.fetch)

    expect(Object.keys(store.json(readingsOf('17900000001')).readings)).toEqual(expected)
    expect(api.calls).toHaveLength(3)
  })

  it('keeps the readings already taken when the schedule changes, and stores the shared day 7 once', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: scheduled('2-7-28') })
    let views = 20
    const api = simulatedInsights({ answer: () => ({ status: 200, body: { data: [{ name: 'views', values: [{ value: views }] }] } }) })

    await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)
    await runCollector('2026-12-08T09:00:00Z', { QUEUE: store.bucket }, api.fetch)
    const before = store.json(readingsOf('17900000001')).readings

    store.objects.set(FOLLOW, JSON.stringify(scheduled('1-3-7')))
    views = 99
    // Day 7 again, now under 24h/72h/7d: already stored, so no call and no write.
    await runCollector('2026-12-08T10:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toHaveLength(2)
    expect(store.json(readingsOf('17900000001')).readings).toEqual(before)
    expect(store.puts.filter((key) => key === readingsOf('17900000001'))).toHaveLength(2)
  })

  it('takes the open checkpoints of the new schedule after a switch, next to the old ones', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: scheduled('2-7-28') })
    const api = simulatedInsights({ values: { '17900000001': { views: 5 } } })

    await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)
    store.objects.set(FOLLOW, JSON.stringify(scheduled('1-3-7')))
    await runCollector('2026-12-04T09:00:00Z', { QUEUE: store.bucket }, api.fetch)
    await runCollector('2026-12-04T10:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(Object.keys(store.json(readingsOf('17900000001')).readings)).toEqual(['2', '3'])
    expect(api.calls).toHaveLength(2)
  })

  it('refuses a follow list with a schedule it does not know, and reads nothing', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: scheduled('1-2-3') })
    const api = simulatedInsights({ values: { '17900000001': { views: 5 } } })

    const lines = await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toEqual([])
    expect(store.puts).toEqual([])
    expect(lines.join('\n')).toContain('unknown schedule \\"1-2-3\\"')
  })
})

describe('the token and the stored readings stay safe', () => {
  const second = { post: 'published/2026-12-01-harbour-two', format: 'carousel', id: '17900000003', published: '2026-12-01T08:15:00Z' }

  it('reads token.json without writing it, and never logs the token, even when Instagram echoes it', async () => {
    const token = tokenFile()
    const store = memoryBucket({ 'token.json': token, [FOLLOW]: follow(carousel) })
    const api = simulatedInsights({ answer: (call) => ({ status: 500, body: { error: { message: `boom for access_token=${call.token}`, code: 2 } } }) })

    const lines = await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(store.objects.get('token.json')).toBe(token)
    expect(store.puts).not.toContain('token.json')
    expect(lines.join('\n')).not.toContain(TEST_TOKEN)
    expect(lines.join('\n')).toContain('[token]')
  })

  it('calls nothing and writes nothing while there is no usable token', async () => {
    for (const files of [{}, { 'token.json': '{oops' }, { 'token.json': JSON.stringify({ version: 1, token: TEST_TOKEN, expires_at: '2026-12-02T00:00:00Z' }) }]) {
      const store = memoryBucket({ ...files, [FOLLOW]: follow(carousel) })
      const api = simulatedInsights({ values: { '17900000001': { views: 1 } } })

      const lines = await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

      expect(api.calls).toEqual([])
      expect(store.puts).toEqual([])
      expect(JSON.parse(lines.at(-1)!)).toMatchObject({ error: true })
    }
  })

  it('a failed call or write for one media loses no stored reading and does not stop the others', async () => {
    const stored = {
      version: 1, id: '17900000001', format: 'carousel', published: carousel.published,
      readings: { '2': { at: '2026-11-24T09:00:00Z', age_days: 2.03, metrics: { views: 3 } } },
    }
    // Published on 22 Nov: day 7 window open on 29 Nov.
    const old = { ...carousel, published: '2026-11-22T08:15:00Z' }
    const twin = { ...second, published: '2026-11-22T08:15:00Z' }
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(old, twin), [readingsOf('17900000001')]: { ...stored, published: old.published } })
    store.failing.add(readingsOf('17900000001'))
    const api = simulatedInsights({ values: { '17900000001': { views: 70 }, '17900000003': { views: 71 } } })

    const lines = await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(store.json(readingsOf('17900000001')).readings).toEqual(stored.readings)
    expect(store.json(readingsOf('17900000003')).readings['7'].metrics.views).toBe(71)
    expect(JSON.parse(lines.at(-1)!)).toMatchObject({ read: 1, failed: 1, error: true })
  })

  it('never overwrites a readings file it cannot read', async () => {
    const broken = '{"version": 2, "readings": {}}'
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(carousel), [readingsOf('17900000001')]: broken })
    const api = simulatedInsights({ values: { '17900000001': { views: 1 } } })

    const lines = await runCollector('2026-12-03T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toEqual([])
    expect(store.objects.get(readingsOf('17900000001'))).toBe(broken)
    expect(lines.join('\n')).toContain('left as it is')
  })
})

describe('profiles', () => {
  it('reads each profile from its own bucket and token, and a missing binding does not stop the next', async () => {
    const a = memoryBucket({ 'token.json': tokenFile('IGexample-token-a'), [FOLLOW]: follow(carousel) })
    const b = memoryBucket({ 'token.json': tokenFile('IGexample-token-b'), [FOLLOW]: follow(carousel) })
    const api = simulatedInsights({ values: { '17900000001': { views: 1 } } })
    const PROFILES = [{ id: 'gone', queue: 'QUEUE_GONE' }, { id: 'spati', queue: 'QUEUE_SPATI' }, { id: 'other', queue: 'QUEUE_OTHER' }]

    const lines = await runCollector('2026-12-03T09:00:00Z', { PROFILES, QUEUE_SPATI: a.bucket, QUEUE_OTHER: b.bucket }, api.fetch)

    expect(api.calls.map((call) => call.token)).toEqual(['IGexample-token-a', 'IGexample-token-b'])
    expect(a.objects.has(readingsOf('17900000001'))).toBe(true)
    expect(b.objects.has(readingsOf('17900000001'))).toBe(true)
    expect(lines.map((line) => JSON.parse(line).profile)).toEqual(['gone', 'spati', 'other'])
    expect(JSON.parse(lines[0]!).message).toContain('no R2 binding called QUEUE_GONE')
  })
})
