// Several Instagram profiles behind one Worker (the PROFILES var): each one with
// its own private bucket, token secret and pacing, one round each in turn.
// Through the Worker as deployed, against simulated Graph APIs. No network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import manifest from '../../../contracts/queue/examples/valid/manifest.json'
import { simulatedInstagram } from './instagram'
import { memoryBucket, NO_SPACING, runWorker, TEST_SECRET } from './support'
import type { QueueBucket } from '../src/bucket'
import { profilesFromEnv } from '../src/profiles'

const [, CAROUSEL_ITEM, IMAGE_ITEM] = manifest.items
const NOW = '2027-01-14T10:00:00Z'
const REPORT = 'reports/2027-01-14T10:00:00.000Z.json'
const SPATI_TOKEN = 'IGspati-test-secret-not-real'
const AUXIO_TOKEN = 'IGauxio-test-secret-not-real'

const queue = (...items: (typeof manifest.items)[number][]) => ({ version: 1, items })

/** One simulated Instagram account per token: a request reaches the account its token belongs to. */
function instagramAccounts(accounts: Record<string, ReturnType<typeof simulatedInstagram>>): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input))
    const params = (init?.method ?? 'GET') === 'GET' ? url.searchParams : new URLSearchParams(String(init?.body ?? ''))
    const account = accounts[params.get('access_token') ?? '']
    if (account === undefined) return new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token' } }), { status: 400 })
    return account.fetch(input, init)
  }
}

const PROFILES = [
  { id: 'spati', queue: 'QUEUE', secret: 'INSTAGRAM_ACCESS_TOKEN' },
  { id: 'auxio', queue: 'QUEUE_AUXIO', secret: 'INSTAGRAM_ACCESS_TOKEN_AUXIO' },
]

let logs: string[]
beforeEach(() => {
  logs = []
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(' ')))
})
afterEach(() => vi.restoreAllMocks())

function twoProfiles() {
  const spati = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
  const auxio = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!) })
  const spatiInstagram = simulatedInstagram()
  const auxioInstagram = simulatedInstagram()
  const env: Record<string, unknown> = {
    ...NO_SPACING,
    PROFILES,
    QUEUE: spati.bucket,
    QUEUE_AUXIO: auxio.bucket,
    INSTAGRAM_ACCESS_TOKEN: SPATI_TOKEN,
    INSTAGRAM_ACCESS_TOKEN_AUXIO: AUXIO_TOKEN,
  }
  const fetch = instagramAccounts({ [SPATI_TOKEN]: spatiInstagram, [AUXIO_TOKEN]: auxioInstagram })
  return { spati, auxio, spatiInstagram, auxioInstagram, env, fetch }
}

describe('today\'s single-profile deployment (no PROFILES var)', () => {
  it('publishes from QUEUE with the INSTAGRAM_ACCESS_TOKEN secret and logs the same line as before', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const instagram = simulatedInstagram()

    await runWorker(NOW, { QUEUE: store.bucket, INSTAGRAM_ACCESS_TOKEN: TEST_SECRET }, undefined, {
      fetch: instagramAccounts({ [TEST_SECRET]: instagram }),
    })

    const media = instagram.profile[0]!
    expect(store.json('published.json').items).toEqual({ [IMAGE_ITEM!.id]: { media: media.id, permalink: media.permalink } })
    expect(store.json('token.json').token).toBe(TEST_SECRET)
    expect(store.reports()).toEqual([REPORT])
    expect(logs.map((line) => JSON.parse(line))).toEqual([
      { at: '2027-01-14T10:00:00.000Z', error: false, warnings: 0, published: 1, already: 0, postponed: 0, failed: 0 },
    ])
  })
})

describe('two profiles', () => {
  it('both publish, each from its own bucket to its own account, outcomes and reports in its own bucket', async () => {
    const { spati, auxio, spatiInstagram, auxioInstagram, env, fetch } = twoProfiles()

    await runWorker(NOW, env, undefined, { fetch })

    expect(spatiInstagram.created()).toEqual([{ image_url: IMAGE_ITEM!.files[0], caption: IMAGE_ITEM!.caption }])
    expect(auxioInstagram.created().at(-1)).toMatchObject({ media_type: 'CAROUSEL', caption: CAROUSEL_ITEM!.caption })
    expect(Object.keys(spati.json('published.json').items)).toEqual([IMAGE_ITEM!.id])
    expect(Object.keys(auxio.json('published.json').items)).toEqual([CAROUSEL_ITEM!.id])
    expect(spati.json('token.json').token).toBe(SPATI_TOKEN)
    expect(auxio.json('token.json').token).toBe(AUXIO_TOKEN)
    expect(spati.json(REPORT).published.map((item: { id: string }) => item.id)).toEqual([IMAGE_ITEM!.id])
    expect(auxio.json(REPORT).published.map((item: { id: string }) => item.id)).toEqual([CAROUSEL_ITEM!.id])
    expect(logs.map((line) => JSON.parse(line))).toEqual([
      expect.objectContaining({ profile: 'spati', published: 1, failed: 0 }),
      expect.objectContaining({ profile: 'auxio', published: 1, failed: 0 }),
    ])
  })

  it('a profile whose round throws does not stop the next one', async () => {
    const { auxio, auxioInstagram, env, fetch } = twoProfiles()
    const broken: QueueBucket = {
      get: async () => {
        throw new Error(`bucket down for ${SPATI_TOKEN}`)
      },
      put: async () => {
        throw new Error(`bucket down for ${SPATI_TOKEN}`)
      },
    }

    await runWorker(NOW, { ...env, QUEUE: broken }, undefined, { fetch })

    expect(auxioInstagram.published()).toHaveLength(1)
    expect(Object.keys(auxio.json('published.json').items)).toEqual([CAROUSEL_ITEM!.id])
    const [first, second] = logs.map((line) => JSON.parse(line))
    expect(first).toMatchObject({ profile: 'spati', error: true })
    expect(second).toMatchObject({ profile: 'auxio', error: false, published: 1 })
  })

  it('a profile whose Instagram calls fail does not block the other, and its failure stays in its own report', async () => {
    const { spati, auxio, env, fetch } = twoProfiles()
    const auxioDown = simulatedInstagram({ fail: () => 'Service temporarily unavailable' })

    await runWorker(NOW, env, undefined, {
      fetch: async (input, init) => {
        const text = String(init?.body ?? '') + String(input)
        return text.includes(AUXIO_TOKEN) ? auxioDown.fetch(input, init) : fetch(input, init)
      },
    })

    expect(Object.keys(spati.json('published.json').items)).toEqual([IMAGE_ITEM!.id])
    expect(spati.json(REPORT).failed).toEqual([])
    expect(auxio.objects.has('published.json')).toBe(false)
    expect(auxio.json(REPORT).failed.map((item: { id: string }) => item.id)).toEqual([CAROUSEL_ITEM!.id])
  })

  it('a profile with a missing bucket binding is logged and skipped, the other publishes', async () => {
    const { auxio, env, fetch } = twoProfiles()
    delete env.QUEUE

    await runWorker(NOW, env, undefined, { fetch })

    expect(Object.keys(auxio.json('published.json').items)).toEqual([CAROUSEL_ITEM!.id])
    const [first, second] = logs.map((line) => JSON.parse(line))
    expect(first).toMatchObject({ profile: 'spati', error: true })
    expect(first.message).toContain('QUEUE')
    expect(second).toMatchObject({ profile: 'auxio', published: 1 })
  })

  it('a profile without its token secret names its own secret in its report', async () => {
    const { auxio, env, fetch } = twoProfiles()
    delete env.INSTAGRAM_ACCESS_TOKEN_AUXIO

    await runWorker(NOW, env, undefined, { fetch })

    expect(auxio.json(REPORT).warnings).toEqual([expect.stringContaining('the INSTAGRAM_ACCESS_TOKEN_AUXIO secret is not set')])
  })

  it('applies each profile\'s own spacing and quiet hours', async () => {
    const { spati, auxio, env, fetch } = twoProfiles()
    env.PROFILES = [PROFILES[0], { ...PROFILES[1], quietHours: '09:00-11:00', timeZone: 'UTC' }]

    await runWorker(NOW, env, undefined, { fetch })

    expect(Object.keys(spati.json('published.json').items)).toEqual([IMAGE_ITEM!.id])
    expect(auxio.objects.has('published.json')).toBe(false)
    expect(auxio.json(REPORT).postponed).toEqual([expect.objectContaining({ id: CAROUSEL_ITEM!.id, reason: 'quiet-hours' })])
  })

  it('accepts PROFILES as a JSON string too', async () => {
    const { spati, auxio, env, fetch } = twoProfiles()
    env.PROFILES = JSON.stringify(PROFILES)

    await runWorker(NOW, env, undefined, { fetch })

    expect(spati.objects.has('published.json')).toBe(true)
    expect(auxio.objects.has('published.json')).toBe(true)
  })

  it('never puts a token in a log line or a report, even when Meta or the bucket echoes it', async () => {
    const { spati, auxio, env } = twoProfiles()
    // Meta answers every call with an error that quotes the token it received.
    const echo: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      const params = (init?.method ?? 'GET') === 'GET' ? url.searchParams : new URLSearchParams(String(init?.body ?? ''))
      const token = params.get('access_token') ?? ''
      return new Response(JSON.stringify({ error: { message: `Invalid token ${token} (${encodeURIComponent(token)})` } }), { status: 400 })
    }
    // A bucket whose error quotes the profile's own token.
    const broken: QueueBucket = {
      get: async () => {
        throw new Error(`down ${SPATI_TOKEN}`)
      },
      put: async () => {
        throw new Error(`down ${SPATI_TOKEN}`)
      },
    }

    await runWorker(NOW, env, undefined, { fetch: echo })
    await runWorker('2027-01-14T10:15:00Z', { ...env, QUEUE: broken }, undefined, { fetch: echo })

    const reports = [spati, auxio].flatMap((store) => store.reports().map((key) => store.objects.get(key)!))
    expect(reports).toHaveLength(3)
    expect(logs).toHaveLength(4)
    for (const text of [...logs, ...reports]) {
      expect(text).not.toContain(SPATI_TOKEN)
      expect(text).not.toContain(AUXIO_TOKEN)
    }
  })
})

describe('a PROFILES var the Worker cannot read', () => {
  it('runs no round and logs why, without guessing a profile', async () => {
    const { spati, auxio, env, fetch } = twoProfiles()
    env.PROFILES = '[{"id": "spati"'

    await runWorker(NOW, env, undefined, { fetch })

    expect(spati.objects.has('published.json')).toBe(false)
    expect(auxio.objects.has('published.json')).toBe(false)
    expect(logs.map((line) => JSON.parse(line))).toEqual([expect.objectContaining({ error: true, message: expect.stringContaining('PROFILES') })])
  })

  it('skips an entry without id, queue or secret, and two entries on the same bucket, and runs the valid ones', async () => {
    const { spati, auxio, env, fetch } = twoProfiles()
    env.PROFILES = [PROFILES[0], { id: 'nobucket', secret: 'X' }, { id: 'twin', queue: 'QUEUE', secret: 'Y' }, PROFILES[1]]

    await runWorker(NOW, env, undefined, { fetch })

    expect(spati.objects.has('published.json')).toBe(true)
    expect(auxio.objects.has('published.json')).toBe(true)
    const lines = logs.map((line) => JSON.parse(line))
    expect(lines.filter((line) => line.error === true).map((line) => line.profile)).toEqual(['nobucket', 'twin'])
  })
})

describe('the spacing of a profile', () => {
  const read = (spacingMinutes: unknown) =>
    profilesFromEnv({ PUBLISH_SPACING_MINUTES: '60', PROFILES: [{ id: 'spati', queue: 'QUEUE', secret: 'INSTAGRAM_ACCESS_TOKEN', spacingMinutes }] })

  it('is read from a JSON number, as wrangler.jsonc writes it', () => {
    expect(read(90)).toEqual({ ok: true, profiles: [expect.objectContaining({ pacing: expect.objectContaining({ PUBLISH_SPACING_MINUTES: '90' }) })], problems: [] })
  })

  it('is still read from a string', () => {
    expect(read('90')).toMatchObject({ ok: true, profiles: [{ pacing: { PUBLISH_SPACING_MINUTES: '90' } }], problems: [] })
  })

  it.each([[true], [Number.NaN], [{ minutes: 90 }]])('reports %j, which is not a number, and keeps the Worker spacing', (value) => {
    expect(read(value)).toMatchObject({
      ok: true,
      profiles: [{ pacing: { PUBLISH_SPACING_MINUTES: '60' } }],
      problems: [{ profile: 'spati', message: '`spacingMinutes` is not a number of minutes: the Worker\'s PUBLISH_SPACING_MINUTES is used' }],
    })
  })
})
