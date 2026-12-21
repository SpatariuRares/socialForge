import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStudioServer } from '../server/app'
import { connectProfile } from '../server/credentials/connection'
import { memoryCredentialStore, type OpenedStore } from '../server/credentials/store'
import { composePublishing } from '../server/publishing/compose'
import { fakeS3, type FakeS3 } from './fakeS3'
import type { CalendarPost } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

const VALID = { accessKeyId: '0123456789abcdef0123456789abcdef', secretAccessKey: 'f'.repeat(32) + 'e'.repeat(32) }
const WRONG = { accessKeyId: 'abcdefabcdefabcdefabcdefabcdefab', secretAccessKey: '1'.repeat(64) }
const ENV_KEYS = { accessKeyId: '9'.repeat(32), secretAccessKey: '8'.repeat(64) }
const SECRETS = [VALID, WRONG, ENV_KEYS].flatMap((keys) => [keys.accessKeyId, keys.secretAccessKey])
const reel = calendarId('approved/2027-03-05-harbour-lights', 'reel')

let root: string
let s3: FakeS3
let server: Server | undefined
let baseUrl: string
let seen: string[]
let logged: string[]

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

/** R2 that knows one access key id per bucket (here the same two for both), like a real token would. */
function r2Accepting(...ids: string[]) {
  return async (request: Request) => {
    const authorization = request.headers.get('authorization') ?? ''
    if (!ids.some((id) => authorization.includes(`Credential=${id}/`))) {
      return new Response('<Error><Code>InvalidAccessKeyId</Code></Error>', { status: 403 })
    }
    return s3.fetch(request)
  }
}

const settings = () => ({
  STUDIO_CONTENT: join(root, 'content'),
  STUDIO_RENDERS: join(root, 'renders'),
  STUDIO_SCHEDULE_TIMES: '12:30',
  STUDIO_TIMEZONE: 'Europe/Rome',
  STUDIO_R2_ACCOUNT_ID: 'testaccount',
  STUDIO_R2_PRIVATE_BUCKET: 'queue',
  STUDIO_R2_PUBLIC_BUCKET: 'media',
  STUDIO_R2_PUBLIC_URL: 'https://media.example.org',
})

/** Start Studio for one profile with these environment variables and this store. */
async function start(env: NodeJS.ProcessEnv, store: OpenedStore, fetch = r2Accepting(VALID.accessKeyId, ENV_KEYS.accessKeyId)) {
  const r2 = { fetch }
  const connected = await connectProfile({
    profile: 'default',
    env,
    store,
    compose: (profileEnv) => composePublishing(profileEnv, root, '/api', r2),
    r2,
  })
  logged.push(...connected.describe)
  server = createStudioServer({ staticDir: root, profiles: [{ id: 'default', label: 'Studio', ...connected }] })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** Every response body is kept, to check no key ever comes back. */
async function call(path: string, init?: RequestInit) {
  const response = await fetch(`${baseUrl}${path}`, init)
  const text = await response.text()
  seen.push(text)
  return { status: response.status, body: text ? JSON.parse(text) : undefined }
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const status = async () => (await call('/api/credentials')).body
const calendar = async () => (await call('/api/calendar')).body

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-credentials-'))
  await write(join(root, 'content/approved/2027-03-05-harbour-lights/copy.json'), JSON.stringify({ name: 'Harbour lights', formats: ['reel'], caption: 'Lights.' }))
  await write(join(root, 'renders/harbour-lights/reel.mp4'), 'reel bytes')
  s3 = fakeS3()
  s3.put('queue/manifest.json', '{ "version": 1, "items": [] }')
  seen = []
  logged = []
  for (const method of ['log', 'error', 'warn', 'info'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(' ')))
  }
})

afterEach(async () => {
  // No key in any response, log line or startup line, whatever the test did.
  for (const text of [...seen, ...logged]) for (const secret of SECRETS) expect(text).not.toContain(secret)
  vi.restoreAllMocks()
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
  await rm(root, { recursive: true, force: true })
})

describe('R2 keys kept in the credential store', () => {
  it('without keys, scheduling is off and Studio offers to connect', async () => {
    await start(settings(), { available: true, store: memoryCredentialStore('Keychain') })

    expect(await status()).toEqual({
      r2: true,
      connected: false,
      source: 'none',
      store: { available: true, name: 'Keychain' },
      variables: { accessKeyId: 'STUDIO_R2_ACCESS_KEY_ID', secretAccessKey: 'STUDIO_R2_SECRET_ACCESS_KEY' },
      buckets: { queue: 'queue', media: 'media' },
    })
    expect((await calendar()).scheduling).toBeUndefined()
  })

  it('without keys, says the queue cannot be read and leaves no post editable, as it may be queued', async () => {
    await write(join(root, 'content/drafts/orbit/copy.json'), JSON.stringify({ formats: ['carousel'], hook: 'Orbit' }))
    await write(join(root, 'planned/2027-03-06-orbit/delivery.json'), JSON.stringify({ state: 'drafts' }))
    await start({ ...settings(), STUDIO_DATED_FOLDERS: `carousel=${join(root, 'planned')}` }, { available: true, store: memoryCredentialStore('Keychain') })

    const data = await calendar()

    expect(data.problems).toEqual([
      {
        source: 'queue',
        path: 'queue',
        message: 'The queue is on R2 but this computer has no R2 keys: connect the queue in Settings to see what is queued. Until then no post can be moved or changed here.',
      },
    ])
    expect(data.posts.length).toBeGreaterThan(0)
    expect(data.posts.filter((entry: CalendarPost) => entry.offers?.move.ok || entry.offers?.approve.ok || entry.offers?.unplan.ok)).toEqual([])
  })

  it('tests valid keys against both buckets, saves them, and connects scheduling without a restart', async () => {
    const store = memoryCredentialStore('Keychain')
    await start(settings(), { available: true, store })

    const saved = await post('/api/credentials', VALID)

    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({ connected: true, source: 'store' })
    expect(store.kept.get('default')).toEqual(VALID)
    const checked = s3.requests.filter((request) => request.url.includes('prefix=_studio_check_'))
    expect(checked.map((request) => request.bucket).sort()).toEqual(['media', 'queue'])
    expect((await calendar()).scheduling).toEqual({ times: ['12:30'] })
    expect((await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00+01:00' })).status).toBe(200)
    expect(JSON.parse(s3.text('queue/manifest.json') ?? '{}').items).toHaveLength(1)
  })

  it('refuses keys R2 does not accept and saves nothing', async () => {
    const store = memoryCredentialStore('Keychain')
    await start(settings(), { available: true, store })

    const refused = await post('/api/credentials', WRONG)

    expect(refused.status).toBe(422)
    expect(refused.body.error).toBe('R2 refused these keys for the queue bucket queue (403): nothing was saved')
    expect(store.kept.size).toBe(0)
    expect(await status()).toMatchObject({ connected: false, source: 'none' })
  })

  it('refuses keys one bucket does not accept and saves nothing', async () => {
    const store = memoryCredentialStore('Keychain')
    await start(settings(), { available: true, store })
    s3.failNext('GET', 'media/', 403)

    const refused = await post('/api/credentials', VALID)

    expect(refused.status).toBe(422)
    expect(refused.body.error).toBe('R2 refused these keys for the media bucket media (403): nothing was saved')
    expect(store.kept.size).toBe(0)
  })

  it('refuses keys that are not R2 keys before asking R2', async () => {
    const store = memoryCredentialStore('Keychain')
    await start(settings(), { available: true, store })

    const refused = await post('/api/credentials', { accessKeyId: 'short', secretAccessKey: VALID.secretAccessKey })

    expect(refused.status).toBe(400)
    expect(refused.body.error).toBe('An R2 access key id is 32 hexadecimal characters and its secret 64')
    expect(s3.requests).toHaveLength(0)
    expect(store.kept.size).toBe(0)
  })

  it('reconnects at startup from the store, with no prompt', async () => {
    const store = memoryCredentialStore('Keychain')
    await store.save('default', VALID)
    await start(settings(), { available: true, store })

    expect(await status()).toMatchObject({ connected: true, source: 'store' })
    expect((await calendar()).scheduling).toEqual({ times: ['12:30'] })
    expect(logged).toContain('R2 keys from the Keychain')
  })

  it('replaces the kept keys with new ones that pass the test', async () => {
    const store = memoryCredentialStore('Keychain')
    await store.save('default', ENV_KEYS)
    await start(settings(), { available: true, store })

    expect((await post('/api/credentials', VALID)).status).toBe(200)
    expect(store.kept.get('default')).toEqual(VALID)
  })

  it('removal forgets the keys and disconnects scheduling', async () => {
    const store = memoryCredentialStore('Keychain')
    await store.save('default', VALID)
    await start(settings(), { available: true, store })

    const removed = await post('/api/credentials/remove', {})

    expect(removed.status).toBe(200)
    expect(removed.body).toMatchObject({ connected: false, source: 'none' })
    expect(store.kept.size).toBe(0)
    expect((await calendar()).scheduling).toBeUndefined()
    expect((await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00+01:00' })).status).toBe(404)
  })

  it('environment variables win over the store for the session', async () => {
    const store = memoryCredentialStore('Keychain')
    await store.save('default', VALID)
    await start({ ...settings(), STUDIO_R2_ACCESS_KEY_ID: ENV_KEYS.accessKeyId, STUDIO_R2_SECRET_ACCESS_KEY: ENV_KEYS.secretAccessKey }, { available: true, store }, r2Accepting(ENV_KEYS.accessKeyId))

    expect(await status()).toMatchObject({ connected: true, source: 'env' })
    expect((await calendar()).scheduling).toEqual({ times: ['12:30'] })
    const refused = await post('/api/credentials', VALID)
    expect(refused.status).toBe(409)
    expect(store.kept.get('default')).toEqual(VALID)
  })

  it('without a credential store, says so and uses the environment variables for the session', async () => {
    const store: OpenedStore = { available: false, name: 'Secret Service', reason: 'Secret Service is not running or cannot be reached (PlatformFailure)' }
    await start({ ...settings(), STUDIO_R2_ACCESS_KEY_ID: ENV_KEYS.accessKeyId, STUDIO_R2_SECRET_ACCESS_KEY: ENV_KEYS.secretAccessKey }, store)

    expect(await status()).toMatchObject({
      connected: true,
      source: 'env',
      store: { available: false, name: 'Secret Service', reason: 'Secret Service is not running or cannot be reached (PlatformFailure)' },
    })
    expect((await calendar()).scheduling).toEqual({ times: ['12:30'] })
    expect(logged.some((line) => line.startsWith('No credential store: Secret Service is not running'))).toBe(true)
  })

  it('without a credential store or keys, scheduling is off and keys cannot be saved', async () => {
    await start(settings(), { available: false, name: 'Secret Service', reason: 'Secret Service is not running or cannot be reached (PlatformFailure)' })

    expect(await status()).toMatchObject({ connected: false, source: 'none', store: { available: false } })
    const refused = await post('/api/credentials', VALID)
    expect(refused.status).toBe(503)
    expect(refused.body.error).toBe(
      'No credential store on this system (Secret Service is not running or cannot be reached (PlatformFailure)): set STUDIO_R2_ACCESS_KEY_ID and STUDIO_R2_SECRET_ACCESS_KEY in the environment and restart Studio',
    )
    expect(s3.requests).toHaveLength(0)
  })

  it('answers key entry only from Studio itself', async () => {
    const store = memoryCredentialStore('Keychain')
    await start(settings(), { available: true, store })

    expect((await post('/api/credentials', VALID, { origin: 'http://evil.example' })).status).toBe(403)
    expect((await post('/api/credentials/remove', {}, { origin: 'http://evil.example' })).status).toBe(403)
    expect((await call('/api/credentials', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(VALID) })).status).toBe(415)
    expect(store.kept.size).toBe(0)
  })

  it('a profile without R2 buckets has no keys to enter', async () => {
    const store = memoryCredentialStore('Keychain')
    const { STUDIO_R2_ACCOUNT_ID: _a, STUDIO_R2_PRIVATE_BUCKET: _b, STUDIO_R2_PUBLIC_BUCKET: _c, STUDIO_R2_PUBLIC_URL: _d, ...local } = settings()
    await start(local, { available: true, store })

    expect(await status()).toMatchObject({ r2: false, connected: false })
    expect((await post('/api/credentials', VALID)).status).toBe(404)
  })
})
