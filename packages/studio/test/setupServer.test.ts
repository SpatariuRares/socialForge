import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStudioServer } from '../server/app'
import { memoryCredentialStore, type OpenedStore } from '../server/credentials/store'
import { envManaged } from '../server/profiles'
import { openProfileRegistry } from '../server/setup/registry'
import { setupRoutes } from '../server/setup/routes'
import { fakeS3, type FakeS3 } from './fakeS3'

const KEYS = { accessKeyId: '0123456789abcdef0123456789abcdef', secretAccessKey: 'f'.repeat(64) }
const QUEUE = { accountId: 'a'.repeat(32), privateBucket: 'spati-queue', publicBucket: 'spati-media', publicUrl: 'https://media.example.org' }

let home: string
let appData: string
let page: string
let s3: FakeS3
let store: ReturnType<typeof memoryCredentialStore>
let opened: number
let server: Server | undefined
let baseUrl: string

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

/** A ReelForge project like `~/dev/spAttI`, with one approved reel. */
async function project(dir: string) {
  for (const folder of ['content/drafts', 'content/published', '.reelforge-renders', 'out/reel/programmati', 'out/reel/bozze', 'out/caroselli/programmati', 'out/caroselli/bozze']) {
    await mkdir(join(dir, folder), { recursive: true })
  }
  await write(join(dir, 'content/approved/2027-03-05-harbour-lights/copy.json'), JSON.stringify({ name: 'Harbour lights', formats: ['reel'], caption: 'Lights.' }))
  return dir
}

const file = () => join(appData, 'profiles.json')

/** Start Studio on the app data folder, as `npm start` does with no environment settings. */
async function start() {
  const r2 = { fetch: (request: Request) => s3.fetch(request) }
  const openStore = async (): Promise<OpenedStore> => {
    opened++
    return { available: true, store }
  }
  const registry = await openProfileRegistry({ file: file(), openStore, env: {}, r2 })
  server = createStudioServer({ staticDir: home, profiles: registry, routes: [setupRoutes(registry, { home })] })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
async function stop() {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
}

async function call(path: string, init?: RequestInit) {
  const response = await fetch(`${baseUrl}${path}`, init)
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : undefined }
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

/** The form of the first-run setup, filled with what detection found. */
async function form(handle: string, dir: string, queue?: typeof QUEUE) {
  const { body } = await post('/api/setup/detect', { path: dir })
  return { handle, timeZone: 'Europe/Rome', project: dir, folders: body.folders, ...(queue && { queue }) }
}

beforeEach(async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'studio-setup-server-')))
  home = join(root, 'home')
  appData = join(root, 'app-data')
  page = await project(join(home, 'dev', 'spAttI'))
  s3 = fakeS3()
  s3.put('spati-queue/manifest.json', '{ "version": 1, "items": [] }')
  store = memoryCredentialStore()
  opened = 0
})
afterEach(async () => {
  await stop()
  await rm(join(home, '..'), { recursive: true, force: true })
})

describe('starting Studio with no settings', () => {
  it('has no profile, so the web app shows setup, and opens no credential store', async () => {
    await start()

    expect((await call('/api/setup')).body).toMatchObject({ managed: 'studio', file: file(), profiles: [] })
    expect((await call('/api/profiles')).body).toEqual({ profiles: [] })
    expect(opened).toBe(0)
  })

  it('environment settings are an override: any STUDIO_ setting but the session keys', () => {
    expect(envManaged({})).toBe(false)
    expect(envManaged({ HOME: '/x', PORT: '4330', STUDIO_APP_DATA: '/tmp/x', STUDIO_R2_ACCESS_KEY_ID_SPATI_I00: 'k', STUDIO_INSTAGRAM_TOKEN_SPATI_I00: 't' })).toBe(false)
    // The Idea Lake paths alone only prefill the Idea Lake of the profiles set up in Studio.
    expect(envManaged({ STUDIO_IDEAS: '/v/Idee', STUDIO_IDEAS_VAULT: '/v', STUDIO_IDEAS_REEL_TEMPLATE: '/v/t.md' })).toBe(false)
    expect(envManaged({ STUDIO_CONTENT: 'content' })).toBe(true)
    expect(envManaged({ STUDIO_PROFILES: 'profiles.json' })).toBe(true)
  })
})

describe('setting up a profile inside Studio', () => {
  it('picks the project folder, detects its folders, and opens its calendar with editing on', async () => {
    await start()

    const listing = await post('/api/setup/folders', {})
    expect(listing.body.path).toBe(home)
    const dev = await post('/api/setup/folders', { path: listing.body.folders[0].path })
    expect(dev.body.folders).toEqual([{ name: 'spAttI', path: page, project: true }])

    const saved = await post('/api/setup/profiles', await form('@spat.i00', page))
    expect(saved.status).toBe(200)
    expect(saved.body.saved).toBe('spat-i00')
    expect((await call('/api/profiles')).body.profiles).toEqual([{ id: 'spat-i00', label: '@spat.i00' }])

    const calendar = (await call('/api/p/spat-i00/calendar')).body
    expect(calendar.planning).toBeDefined()
    expect(calendar.posts.map((post: { name: string }) => post.name)).toContain('Harbour lights')
    expect(calendar.scheduling).toBeUndefined()
    // A single profile answers without the prefix too.
    expect((await call('/api/calendar')).body.planning).toBeDefined()
    expect(JSON.parse(await readFile(file(), 'utf8')).profiles[0]).toMatchObject({ id: 'spat-i00', handle: 'spat.i00', project: page })
  })

  it('with the queue set up, connects scheduling once the keys are saved, with no restart', async () => {
    await start()
    await post('/api/setup/profiles', await form('spat.i00', page, QUEUE))
    expect((await call('/api/p/spat-i00/credentials')).body).toMatchObject({ r2: true, connected: false, buckets: { queue: 'spati-queue', media: 'spati-media' } })
    expect((await call('/api/p/spat-i00/calendar')).body.scheduling).toBeUndefined()

    expect((await post('/api/p/spat-i00/credentials', KEYS)).status).toBe(200)

    expect((await call('/api/p/spat-i00/calendar')).body.scheduling).toBeDefined()
    expect(JSON.stringify(JSON.parse(await readFile(file(), 'utf8')))).not.toContain(KEYS.secretAccessKey)
    expect(await store.read('spat-i00')).toEqual(KEYS)
  })

  it('keeps the profiles and the keys across a restart', async () => {
    await start()
    await post('/api/setup/profiles', await form('spat.i00', page, QUEUE))
    await post('/api/p/spat-i00/credentials', KEYS)
    await stop()

    await start()

    expect((await call('/api/profiles')).body.profiles).toEqual([{ id: 'spat-i00', label: '@spat.i00' }])
    expect((await call('/api/p/spat-i00/credentials')).body).toMatchObject({ connected: true, source: 'store' })
  })

  it('refuses a profile it cannot use and keeps nothing', async () => {
    await start()

    const refused = await post('/api/setup/profiles', { ...(await form('spat.i00', page)), timeZone: 'Mars/Olympus' })

    expect(refused).toEqual({ status: 422, body: { error: '"Mars/Olympus" is not a time zone' } })
    expect((await call('/api/setup')).body.profiles).toEqual([])
    await expect(readFile(file())).rejects.toThrow()
  })
})

describe('several profiles', () => {
  it('adds, edits and removes profiles; removing one forgets its keys', async () => {
    const other = await project(join(home, 'dev', 'auxio'))
    await start()
    await post('/api/setup/profiles', await form('spat.i00', page, QUEUE))
    await post('/api/p/spat-i00/credentials', KEYS)
    await post('/api/setup/profiles', await form('auxio.it', other))
    expect((await call('/api/profiles')).body.profiles.map((entry: { id: string }) => entry.id)).toEqual(['spat-i00', 'auxio-it'])

    const twice = await post('/api/setup/profiles', await form('@auxio.it', other))
    expect(twice).toEqual({ status: 409, body: { error: 'There is already a profile for @auxio.it' } })

    const sameFolder = await post('/api/setup/profiles', await form('qa.test', page))
    expect(sameFolder).toEqual({ status: 409, body: { error: `@spat.i00 already uses the project folder ${page}` } })

    const edited = await post('/api/setup/profiles/auxio-it', { ...(await form('auxio.studio', other)), timeZone: 'America/New_York' })
    expect(edited.status).toBe(200)
    expect(edited.body.profiles[1]).toMatchObject({ id: 'auxio-it', handle: 'auxio.studio', timeZone: 'America/New_York' })
    expect((await call('/api/p/auxio-it/calendar')).body.timeZone).toBe('America/New_York')

    const removed = await post('/api/setup/profiles/spat-i00/remove', {})
    expect(removed.status).toBe(200)
    expect(removed.body.profiles.map((entry: { id: string }) => entry.id)).toEqual(['auxio-it'])
    expect(await store.read('spat-i00')).toBeUndefined()
    expect((await call('/api/p/spat-i00/calendar')).status).toBe(404)
    expect(JSON.parse(await readFile(file(), 'utf8')).profiles.map((entry: { id: string }) => entry.id)).toEqual(['auxio-it'])
  })

  it('answers 404 for a profile that is not there', async () => {
    await start()
    expect((await post('/api/setup/profiles/nobody', await form('x', page))).status).toBe(404)
    expect((await post('/api/setup/profiles/nobody/remove', {})).status).toBe(404)
  })
})

describe('the setup routes answer Studio itself only', () => {
  it('refuses another web page, and a folder outside home unless typed', async () => {
    await start()

    const crossed = await post('/api/setup/profiles', await form('spat.i00', page), { origin: 'http://evil.example' })
    expect(crossed).toEqual({ status: 403, body: { error: 'Cross-origin request' } })
    expect((await post('/api/setup/folders', {}, { origin: 'http://evil.example' })).status).toBe(403)
    // A page whose name was rebound to 127.0.0.1 cannot read the folders either.
    const rebound = await new Promise<number>((resolve, reject) => {
      request(`${baseUrl}/api/setup`, { headers: { host: 'evil.example' } }, (response) => {
        response.resume()
        resolve(response.statusCode ?? 0)
      }).on('error', reject).end()
    })
    expect(rebound).toBe(403)

    const outside = await post('/api/setup/folders', { path: join(home, '..') })
    expect(outside.status).toBe(400)
    expect(outside.body.error).toContain('outside your home folder')
    expect((await post('/api/setup/folders', { path: join(home, '..'), typed: true })).status).toBe(200)
  })
})
