// The collector's status file (analytics/status.json): what stopped the collection, what to do, and when it resumes.
import { describe, expect, it } from 'vitest'
import { memoryBucket, runCollector, simulatedInsights, TEST_TOKEN, tokenFile } from './support'

const FOLLOW = 'analytics/follow.json'
const STATUS = 'analytics/status.json'
const readingsOf = (id: string) => `analytics/readings/${id}.json`

// Published on 22 Nov 2026 at 08:15 UTC: the day 7 window is open from 29 Nov 08:15 to 30 Nov 08:15.
const first = { post: 'published/2026-11-22-first', format: 'carousel', id: '17900000001', published: '2026-11-22T08:15:00Z' }
const second = { post: 'published/2026-11-22-second', format: 'carousel', id: '17900000002', published: '2026-11-22T08:15:00Z' }
const third = { post: 'published/2026-11-22-third', format: 'reel', id: '17900000003', published: '2026-11-22T08:15:00Z' }
const follow = (...posts: object[]) => ({ version: 1, posts })

const storedDay2 = (id: string, format = 'carousel') => ({
  version: 1, id, format, published: '2026-11-22T08:15:00Z',
  readings: { '2': { at: '2026-11-24T09:00:00.000Z', age_days: 2.03, metrics: { views: 3 } } },
})

const metaError = (status: number, code: number, message: string, subcode?: number) => ({
  status,
  body: { error: { message, type: 'OAuthException', code, ...(subcode !== undefined && { error_subcode: subcode }), fbtrace_id: 'AbCdEf' } },
})

describe('a permission Instagram refuses', () => {
  it.each([
    ['code 200', metaError(403, 200, '(#200) Requires instagram_business_manage_insights permission')],
    ['code 299', metaError(403, 299, '(#299) Requires extended permission')],
  ])('stops the run, names the missing permission in analytics/status.json and leaves the stored readings untouched (%s)', async (_case, refusal) => {
    const stored = storedDay2('17900000001')
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first, second), [readingsOf('17900000001')]: stored })
    const api = simulatedInsights({ answer: () => refusal })

    const lines = await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    // The first refusal stops the run: the same token would be refused for every media.
    expect(api.calls).toHaveLength(1)
    expect(store.json(readingsOf('17900000001'))).toEqual(stored)
    expect(store.objects.has(readingsOf('17900000002'))).toBe(false)
    expect(store.json(STATUS)).toEqual({
      version: 1,
      state: 'permission',
      since: '2026-11-29T09:00:00.000Z',
      permission: 'instagram_business_manage_insights',
      code: refusal.body.error.code,
      message: expect.stringContaining('instagram_business_manage_insights'),
      action: expect.stringContaining('instagram_business_manage_insights'),
    })
    expect(JSON.parse(lines.at(-1)!)).toMatchObject({ error: true, stopped: 'permission' })
  })

  it('is cleared by the first run Instagram answers again, which takes the readings still open', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first) })
    let refuse = true
    const api = simulatedInsights({
      values: { '17900000001': { views: 70 } },
      answer: () => (refuse ? metaError(403, 200, '(#200) Requires instagram_business_manage_insights permission') : undefined),
    })
    await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    refuse = false
    await runCollector('2026-11-29T10:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(store.json(STATUS)).toEqual({ version: 1, state: 'ok', since: '2026-11-29T10:00:00.000Z' })
    expect(store.json(readingsOf('17900000001')).readings['7'].metrics.views).toBe(70)
  })

  it('a code 10 on one media skips only that media, records it with its id and keeps collecting the others', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first, second, third) })
    const api = simulatedInsights({
      values: { '17900000001': { views: 1 }, '17900000003': { views: 3 } },
      answer: (call) =>
        call.media === '17900000002' ? metaError(403, 10, `(#10) Application does not have permission for this action access_token=${call.token}`) : undefined,
    })

    const lines = await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls.map((call) => call.media)).toEqual(['17900000001', '17900000002', '17900000003'])
    expect(store.json(readingsOf('17900000001')).readings['7'].metrics.views).toBe(1)
    expect(store.json(readingsOf('17900000003')).readings['7'].metrics.views).toBe(3)
    expect(store.objects.has(readingsOf('17900000002'))).toBe(false)
    expect(store.json(STATUS)).toEqual({
      version: 1,
      state: 'ok',
      since: '2026-11-29T09:00:00.000Z',
      media: [{ id: '17900000002', code: 10, message: expect.stringContaining('(#10)') }],
    })
    expect(store.objects.get(STATUS)).not.toContain(TEST_TOKEN)
    expect(JSON.parse(lines.at(-1)!)).not.toHaveProperty('stopped')

    // The next run in the window tries it again; once it answers, the media problem is gone.
    const answering = simulatedInsights({ values: { '17900000002': { views: 2 } } })
    await runCollector('2026-11-29T10:00:00Z', { QUEUE: store.bucket }, answering.fetch)
    expect(answering.calls.map((call) => call.media)).toEqual(['17900000002'])
    expect(store.json(STATUS)).toEqual({ version: 1, state: 'ok', since: '2026-11-29T10:00:00.000Z' })
  })

  it('a metric refused for the media type (code 100) is not a permission failure', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first) })
    const api = simulatedInsights({
      values: { '17900000001': { views: 9 } },
      answer: (call) =>
        call.metrics.includes('follows')
          ? metaError(400, 100, '(#100) The Media Insights API does not support the follows metric for this media product type')
          : undefined,
    })

    await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(store.objects.has(STATUS)).toBe(false)
    expect(store.json(readingsOf('17900000001')).readings['7'].metrics).toMatchObject({ views: 9, follows: null })
  })
})

describe('a token Instagram refuses', () => {
  it.each([
    ['expired', 463, 'expired'],
    ['revoked', 467, 'no longer valid'],
    ['password changed', 460, 'password'],
    ['app removed', 458, 'removed'],
    ['no subcode', undefined, 'no longer valid'],
  ])('stops the run and says to log in again (%s)', async (_case, subcode, said) => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first, second) })
    const api = simulatedInsights({ answer: (call) => metaError(400, 190, `Error validating access token for access_token=${call.token}`, subcode) })

    const lines = await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toHaveLength(1)
    const status = store.json(STATUS)
    expect(status).toMatchObject({ version: 1, state: 'token', code: 190, ...(subcode !== undefined && { subcode }) })
    expect(status.message).toContain(said)
    expect(status.action).toContain('log in again')
    const written = store.objects.get(STATUS)!
    expect(written).not.toContain(TEST_TOKEN)
    expect(written).not.toMatch(/access_token=(?!\[token\])/)
    expect(lines.join('\n')).not.toContain(TEST_TOKEN)
  })

  it('an expired token.json is recorded the same way, without any call', async () => {
    const store = memoryBucket({
      'token.json': JSON.stringify({ version: 1, token: TEST_TOKEN, refreshed_at: '2026-09-29T00:00:00Z', expires_at: '2026-11-28T00:00:00Z' }),
      [FOLLOW]: follow(first),
    })
    const api = simulatedInsights()

    await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toEqual([])
    expect(store.json(STATUS)).toMatchObject({ state: 'token', message: expect.stringContaining('expired'), action: expect.stringContaining('log in again') })
  })
})

describe('a rate limit', () => {
  const usage = (minutes: number, callCount = 100) => ({
    'X-Business-Use-Case-Usage': JSON.stringify({ '17841400000000000': [{ type: 'instagram', call_count: callCount, total_cputime: 12, total_time: 20, estimated_time_to_regain_access: minutes }] }),
  })

  it.each([
    ['code 4', metaError(400, 4, '(#4) Application request limit reached')],
    ['code 17', metaError(400, 17, '(#17) User request limit reached')],
    ['code 613', metaError(400, 613, 'Calls to this api have exceeded the rate limit')],
    ['code 80002', metaError(400, 80002, 'There have been too many calls to this Instagram account')],
    ['HTTP 429', { status: 429, body: { error: { message: 'Too many requests' } } }],
  ])('pauses the run and records when it resumes (%s)', async (_case, limit) => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first, second) })
    const api = simulatedInsights({ answer: () => limit })

    const lines = await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toHaveLength(1)
    // Without an estimate from Instagram, the pause lasts until the next hourly run.
    expect(store.json(STATUS)).toMatchObject({ version: 1, state: 'rate-limited', since: '2026-11-29T09:00:00.000Z', resume_after: '2026-11-29T10:00:00.000Z' })
    expect(JSON.parse(lines.at(-1)!)).toMatchObject({ error: true, stopped: 'rate-limited' })
  })

  it('waits for the time Instagram gives, then resumes where it stopped without skipping or repeating a reading', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first, second, third) })
    let limited = true
    const api = simulatedInsights({
      values: { '17900000001': { views: 1 }, '17900000002': { views: 2 }, '17900000003': { views: 3 } },
      answer: (call) =>
        limited && call.media === '17900000002'
          ? { status: 400, body: metaError(400, 4, '(#4) Application request limit reached').body, headers: usage(45) }
          : undefined,
    })

    await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)
    expect(api.calls.map((call) => call.media)).toEqual(['17900000001', '17900000002'])
    expect(store.json(STATUS)).toMatchObject({ state: 'rate-limited', resume_after: '2026-11-29T09:45:00.000Z' })
    const firstReading = store.objects.get(readingsOf('17900000001'))

    // Still paused before that time: no call at all.
    limited = false
    await runCollector('2026-11-29T09:30:00Z', { QUEUE: store.bucket }, api.fetch)
    expect(api.calls).toHaveLength(2)

    await runCollector('2026-11-29T11:00:00Z', { QUEUE: store.bucket }, api.fetch)
    expect(api.calls.map((call) => call.media)).toEqual(['17900000001', '17900000002', '17900000002', '17900000003'])
    expect(store.objects.get(readingsOf('17900000001'))).toBe(firstReading)
    expect(store.json(readingsOf('17900000002')).readings['7']).toMatchObject({ at: '2026-11-29T11:00:00.000Z', metrics: { views: 2 } })
    expect(store.json(readingsOf('17900000003')).readings['7']).toMatchObject({ at: '2026-11-29T11:00:00.000Z', metrics: { views: 3 } })
    expect(store.json(STATUS)).toEqual({ version: 1, state: 'ok', since: '2026-11-29T11:00:00.000Z' })
  })

  it('never pauses for more than an hour, whatever Instagram estimates, so a checkpoint is retried at least hourly', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first) })
    const api = simulatedInsights({
      answer: () => ({ status: 400, body: metaError(400, 80002, 'There have been too many calls to this Instagram account').body, headers: usage(24 * 60) }),
    })

    await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(store.json(STATUS)).toMatchObject({ state: 'rate-limited', resume_after: '2026-11-29T10:00:00.000Z' })
  })

  it('pauses before Instagram refuses, once the usage headers reach the limit', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first, second) })
    const api = simulatedInsights({
      values: { '17900000001': { views: 1 }, '17900000002': { views: 2 } },
      answer: (call) =>
        call.media === '17900000001'
          ? { status: 200, body: { data: [{ name: 'views', values: [{ value: 1 }] }] }, headers: { 'X-App-Usage': JSON.stringify({ call_count: 100, total_time: 10, total_cputime: 10 }) } }
          : undefined,
    })

    await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls.map((call) => call.media)).toEqual(['17900000001'])
    expect(store.json(readingsOf('17900000001')).readings['7'].metrics.views).toBe(1)
    expect(store.json(STATUS)).toMatchObject({ state: 'rate-limited', resume_after: '2026-11-29T10:00:00.000Z' })
  })
})

describe('the status file', () => {
  it('is not written while the collection has never stopped, nor rewritten while nothing changes', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first) })
    const api = simulatedInsights({ values: { '17900000001': { views: 1 } } })
    await runCollector('2026-11-29T09:00:00Z', { QUEUE: store.bucket }, api.fetch)
    expect(store.puts).not.toContain(STATUS)

    const refusing = simulatedInsights({ answer: () => metaError(403, 200, '(#200) Requires instagram_business_manage_insights permission') })
    const other = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(first) })
    await runCollector('2026-11-29T09:00:00Z', { QUEUE: other.bucket }, refusing.fetch)
    await runCollector('2026-11-29T10:00:00Z', { QUEUE: other.bucket }, refusing.fetch)
    expect(other.puts.filter((key) => key === STATUS)).toHaveLength(1)
    expect(other.json(STATUS).since).toBe('2026-11-29T09:00:00.000Z')
  })
})
