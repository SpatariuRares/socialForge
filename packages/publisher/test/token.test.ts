import { afterEach, describe, expect, it, vi } from 'vitest'

import noToken from '../../../contracts/queue/examples/invalid/token-no-token.json'
import tokenUnknownVersion from '../../../contracts/queue/examples/invalid/token-unknown-version.json'
import seeded from '../../../contracts/queue/examples/valid/token-seeded.json'
import refreshed from '../../../contracts/queue/examples/valid/token.json'
import queued from '../../../contracts/queue/examples/valid/manifest.json'
import type { RoundOutcome } from '../src/report'
import type { PublishDue } from '../src/round'
import { EXPIRY_WARNING, REFRESH_BEFORE_EXPIRY, REFRESH_SEEDED_AFTER } from '../src/token'
import { memoryBucket, runCron } from './support'

// Invented tokens, never real ones.
const SECRET = 'IGexample-secret-not-real'
const NEW = 'IGexample-new-token-not-real'
const SIXTY_DAYS = 60 * 86_400

/** The example manifest with every item due before any round of these tests. */
const manifest = { ...queued, items: queued.items.map((item) => ({ ...item, at: '2026-12-01T00:00:00Z' })) }

const nothing = (): RoundOutcome => ({ published: [], already: [], postponed: [], failed: [] })
const spy = () => vi.fn<PublishDue>(async () => nothing())
const tokenOf = (publishDue: ReturnType<typeof spy>) => publishDue.mock.calls[0]?.[1].token

const at = (base: string, ms: number) => new Date(Date.parse(base) + ms).toISOString()
const DAY = 86_400_000

/** Meta answering a refresh with a new 60-day token. */
const refreshing = () =>
  vi.fn<typeof fetch>(
    async () => new Response(JSON.stringify({ access_token: NEW, token_type: 'bearer', expires_in: SIXTY_DAYS })),
  )
/** Meta refusing a refresh with an error that quotes the token it got. */
const refusing = (token: string) =>
  vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify({ error: { message: `Error validating ${token}`, code: 190 } }), { status: 400 }),
  )

const reportOf = (files: ReturnType<typeof memoryBucket>) => files.json(files.reports().at(-1)!)

afterEach(() => vi.restoreAllMocks())

describe('a missing token.json', () => {
  it('is seeded from the Worker secret, with no expiry yet', async () => {
    const files = memoryBucket({ 'manifest.json': manifest })
    const publishDue = spy()
    await runCron('2027-01-14T10:00:00Z', files.bucket, publishDue, { seed: SECRET })
    expect(files.json('token.json')).toEqual({
      version: 1,
      token: SECRET,
      refreshed_at: '2027-01-14T10:00:00.000Z',
      expires_at: null,
    })
    expect(tokenOf(publishDue)).toBe(SECRET)
  })

  it('without a secret leaves publishing with no token and warns', async () => {
    const files = memoryBucket({ 'manifest.json': manifest })
    const publishDue = spy()
    await runCron('2027-01-14T10:00:00Z', files.bucket, publishDue, { seed: undefined })
    expect(files.objects.has('token.json')).toBe(false)
    expect(tokenOf(publishDue)).toBeNull()
    expect(reportOf(files).warnings).toEqual([
      'no Instagram token: token.json is missing and the INSTAGRAM_ACCESS_TOKEN secret is not set (publisher/README.md)',
    ])
  })

  it('without a secret and with nothing due writes no report', async () => {
    const files = memoryBucket()
    await runCron('2027-01-14T10:00:00Z', files.bucket, spy(), { seed: undefined })
    expect(files.reports()).toEqual([])
  })
})

describe('a seeded token', () => {
  it('is used as it is before 24 hours, without asking Meta', async () => {
    const files = memoryBucket({ 'manifest.json': manifest, 'token.json': seeded })
    const fetch = refreshing()
    const publishDue = spy()
    await runCron(at(seeded.refreshed_at, REFRESH_SEEDED_AFTER - 1), files.bucket, publishDue, { seed: SECRET, fetch })
    expect(fetch).not.toHaveBeenCalled()
    expect(tokenOf(publishDue)).toBe(seeded.token)
    expect(files.json('token.json')).toEqual(seeded)
  })

  it('is refreshed once it is 24 hours old, and the expiry Meta gives is saved', async () => {
    const files = memoryBucket({ 'manifest.json': manifest, 'token.json': seeded })
    const fetch = refreshing()
    const publishDue = spy()
    const now = at(seeded.refreshed_at, REFRESH_SEEDED_AFTER)
    await runCron(now, files.bucket, publishDue, { seed: SECRET, fetch })
    expect(fetch).toHaveBeenCalledOnce()
    expect(files.json('token.json')).toEqual({
      version: 1,
      token: NEW,
      refreshed_at: now,
      expires_at: at(now, SIXTY_DAYS * 1000),
    })
    expect(tokenOf(publishDue)).toBe(NEW)
  })
})

describe('a refreshed token', () => {
  const expiry = refreshed.expires_at

  it('is not refreshed while its expiry is further than the refresh threshold', async () => {
    const files = memoryBucket({ 'token.json': refreshed })
    const fetch = refreshing()
    await runCron(at(expiry, -REFRESH_BEFORE_EXPIRY - 1), files.bucket, spy(), { fetch })
    expect(fetch).not.toHaveBeenCalled()
    expect(files.json('token.json')).toEqual(refreshed)
    expect(files.reports()).toEqual([])
  })

  it('is refreshed at the threshold before it expires, even in a round with nothing due', async () => {
    const files = memoryBucket({ 'token.json': refreshed })
    const fetch = refreshing()
    const now = at(expiry, -REFRESH_BEFORE_EXPIRY)
    await runCron(now, files.bucket, spy(), { fetch })
    expect(fetch).toHaveBeenCalledOnce()
    expect(files.json('token.json').token).toBe(NEW)
    expect(files.json('token.json').expires_at).toBe(at(now, SIXTY_DAYS * 1000))
    expect(files.reports()).toEqual([])
  })

  it('wins over the Worker secret, which only seeds a missing token.json', async () => {
    const files = memoryBucket({ 'manifest.json': manifest, 'token.json': refreshed })
    const publishDue = spy()
    await runCron(at(refreshed.refreshed_at, DAY), files.bucket, publishDue, { seed: SECRET })
    expect(tokenOf(publishDue)).toBe(refreshed.token)
  })
})

describe('a failed refresh', () => {
  const expiry = refreshed.expires_at

  it('does not stop the round: publishing gets the old token, the report says why, and token.json stays', async () => {
    const files = memoryBucket({ 'manifest.json': manifest, 'token.json': refreshed })
    const publishDue = spy()
    const now = at(expiry, -REFRESH_BEFORE_EXPIRY)
    await runCron(now, files.bucket, publishDue, { fetch: refusing(refreshed.token) })
    expect(tokenOf(publishDue)).toBe(refreshed.token)
    expect(files.json('token.json')).toEqual(refreshed)
    const report = reportOf(files)
    expect(report.error).toBeUndefined()
    expect(report.warnings).toEqual([
      'token refresh failed, retried next round: 400: Error validating [token], code 190',
      `the token expires on ${expiry}`,
    ])
  })

  it('on the network still lets the round publish', async () => {
    const files = memoryBucket({ 'manifest.json': manifest, 'token.json': seeded })
    const publishDue = spy()
    await runCron(at(seeded.refreshed_at, 2 * DAY), files.bucket, publishDue)
    expect(publishDue).toHaveBeenCalledOnce()
    expect(reportOf(files).warnings).toEqual(['token refresh failed, retried next round: network: no network in tests'])
  })
})

describe('the expiry warning', () => {
  const expiry = refreshed.expires_at

  it('is silent just before the warning threshold', async () => {
    const files = memoryBucket({ 'manifest.json': manifest, 'token.json': refreshed })
    // A successful refresh would move the expiry: Meta refuses it here.
    await runCron(at(expiry, -EXPIRY_WARNING - 1), files.bucket, spy(), { fetch: refusing(refreshed.token) })
    expect(reportOf(files).warnings).toEqual([
      'token refresh failed, retried next round: 400: Error validating [token], code 190',
      `the token expires on ${expiry}`,
    ])
  })

  it('appears in the report once the token is close to expiry', async () => {
    const files = memoryBucket({ 'token.json': refreshed })
    await runCron(at(expiry, -EXPIRY_WARNING), files.bucket, spy())
    expect(reportOf(files).warnings).toContain(`the token expires on ${expiry}, within 7 days`)
  })

  it('says to log in again once the token has expired, and does not ask Meta', async () => {
    const files = memoryBucket({ 'manifest.json': manifest, 'token.json': refreshed })
    const fetch = refreshing()
    await runCron(at(expiry, 0), files.bucket, spy(), { fetch })
    expect(fetch).not.toHaveBeenCalled()
    expect(reportOf(files).warnings).toEqual([
      `the token expired on ${expiry}: log in again (publisher/README.md)`,
    ])
  })
})

describe('an unreadable token.json', () => {
  it.each([
    ['not JSON', '{ not json'],
    ['an unknown version', tokenUnknownVersion],
    ['no token', noToken],
  ])('(%s) is never overwritten: the round uses the secret and warns', async (_, content) => {
    const files = memoryBucket({ 'manifest.json': manifest, 'token.json': content })
    const before = files.objects.get('token.json')
    const publishDue = spy()
    await runCron('2027-01-14T10:00:00Z', files.bucket, publishDue, { seed: SECRET, fetch: refreshing() })
    expect(files.objects.get('token.json')).toBe(before)
    expect(tokenOf(publishDue)).toBe(SECRET)
    expect(reportOf(files).warnings).toEqual([
      'token.json is unreadable, left as it is: the round used the INSTAGRAM_ACCESS_TOKEN secret; fix or delete token.json',
    ])
  })

  it('in a bucket that does not answer does not stop the round', async () => {
    const files = memoryBucket({ 'manifest.json': manifest })
    const get = files.bucket.get.bind(files.bucket)
    files.bucket.get = async (key) => {
      if (key === 'token.json') throw new Error('bucket unavailable')
      return get(key)
    }
    const publishDue = spy()
    await runCron('2027-01-14T10:00:00Z', files.bucket, publishDue, { seed: SECRET })
    expect(tokenOf(publishDue)).toBe(SECRET)
    expect(reportOf(files).error).toBeUndefined()
    expect(reportOf(files).warnings).toEqual([
      'token.json could not be read (bucket unavailable): the round used the INSTAGRAM_ACCESS_TOKEN secret',
    ])
  })
})

describe('the token', () => {
  it('never appears in a report, a log or any file but token.json', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const files = memoryBucket({ 'manifest.json': manifest, 'token.json': refreshed })
    const failing: PublishDue = async (due) => ({ ...nothing(), failed: due.map((item) => ({ id: item.id, error: 'x' })) })
    await runCron(at(refreshed.expires_at, -1), files.bucket, failing, { fetch: refusing(refreshed.token) })
    await runCron(at(refreshed.expires_at, -2 * DAY), files.bucket, failing, {
      fetch: vi.fn<typeof fetch>(async (url) => {
        throw new TypeError(`fetch failed: ${String(url)}`)
      }),
    })
    const written = [...files.objects].filter(([key]) => key !== 'token.json').map(([, body]) => body)
    const logged = [log, error, warn].flatMap((mock) => mock.mock.calls.flat().map(String))
    expect(files.reports()).toHaveLength(2)
    for (const text of [...written, ...logged]) {
      expect(text).not.toContain(refreshed.token)
      expect(text).not.toContain(encodeURIComponent(refreshed.token))
    }
  })
})
