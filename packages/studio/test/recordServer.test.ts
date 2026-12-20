import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStudioServer } from '../server/app'
import { withReadiness } from '../server/publishing/attention'
import { readProjectCalendar } from '../server/publishing/project'
import { createScheduler } from '../server/publishing/scheduling'
import { localQueueStore } from '../server/publishing/scheduling/localStore'

let root: string
let contentDir: string
let queueDir: string
let server: Server
let baseUrl: string

const itemId = '2027-03-05-harbour-lights-reel'
const entry = {
  id: itemId,
  kind: 'reel',
  at: '2027-03-05T18:30:00+01:00',
  name: 'Harbour lights',
  cf: 'approved/2027-03-05-harbour-lights',
  caption: 'Harbour lights at dusk.',
  files: ['file:///queue/files/a/harbour-lights-reel.mp4'],
  keys: [`${'a'.repeat(32)}/harbour-lights-reel.mp4`],
}

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-record-server-'))
  contentDir = join(root, 'content')
  queueDir = join(root, 'queue')
  await write(join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'), '{}')
  await write(join(queueDir, 'manifest.json'), JSON.stringify({ version: 1, items: [entry] }))
  await write(join(queueDir, 'published.json'), JSON.stringify({ version: 1, items: { [itemId]: { media: '1', permalink: 'https://www.instagram.com/reel/HARBOUR/' } } }))
  await write(join(queueDir, 'files', entry.keys[0]), 'reel bytes')
  const project = { contentDir }
  const loadCalendar = withReadiness(() => readProjectCalendar(project), project)
  const scheduler = createScheduler({
    store: localQueueStore(queueDir),
    loadCalendar,
    files: { contentDir },
    config: { times: [], spacingMinutes: 120, account: 'example.page' },
  })
  server = createStudioServer({ staticDir: root, loadCalendar, scheduler })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

/** A POST with any Host header (fetch cannot set it), as a page after DNS rebinding sends it. */
function rawPost(path: string, body: unknown, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const call = request(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers } }, (response) => {
      response.resume()
      resolve(response.statusCode ?? 0)
    })
    call.on('error', reject)
    call.end(JSON.stringify(body))
  })
}

const manifestIds = async () => JSON.parse(await readFile(join(queueDir, 'manifest.json'), 'utf8')).items.map((item: { id: string }) => item.id)
const recordedFile = () => join(contentDir, 'published/2027-03-05-harbour-lights/publication.json')

describe('the record and cleanup routes', () => {
  it('preview the record, then record it', async () => {
    const preview = await post('/api/publication/preview', { item: itemId })
    expect(preview.status).toBe(200)
    expect(await preview.json()).toMatchObject({ status: 'planned', changes: expect.arrayContaining(['Write approved/2027-03-05-harbour-lights/publication.json']) })

    const recorded = await post('/api/publication/record', { item: itemId })
    expect(recorded.status).toBe(200)
    expect(JSON.parse(await readFile(recordedFile(), 'utf8'))).toEqual({
      url: 'https://www.instagram.com/reel/HARBOUR/',
      date: '2027-03-05',
      account: 'example.page',
      formats: ['reel'],
    })
  })

  it('answer 422 with the problems of a refused record', async () => {
    const response = await post('/api/publication/record', { item: 'nope' })
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ status: 'refused', problems: ['No queued item nope.'] })
  })

  it('preview the cleanup, then clean up the items named', async () => {
    const preview = await post('/api/cleanup/preview', {})
    expect(await preview.json()).toMatchObject({ items: [{ id: itemId, keys: entry.keys }] })
    expect(await manifestIds()).toEqual([itemId])

    const cleaned = await post('/api/cleanup', { items: [itemId] })
    expect(cleaned.status).toBe(200)
    expect(await manifestIds()).toEqual([])
  })

  it('refuse a cleanup whose items are not a list of ids', async () => {
    expect((await post('/api/cleanup', { items: 'all' })).status).toBe(400)
    expect(await manifestIds()).toEqual([itemId])
  })

  it('refuse a request from another web page, or whose Host is not this machine', async () => {
    const port = new URL(baseUrl).port
    expect((await post('/api/publication/record', { item: itemId }, { origin: 'https://elsewhere.example' })).status).toBe(403)
    expect((await post('/api/cleanup', { items: [itemId] }, { origin: 'https://elsewhere.example' })).status).toBe(403)
    expect(await rawPost('/api/publication/record', { item: itemId }, { host: `rebind.example:${port}` })).toBe(403)
    expect(await rawPost('/api/cleanup', { items: [itemId] }, { host: `rebind.example:${port}` })).toBe(403)
    const plain = await fetch(`${baseUrl}/api/cleanup`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ items: [itemId] }) })
    expect(plain.status).toBe(415)
    expect(await manifestIds()).toEqual([itemId])
    await expect(readFile(recordedFile())).rejects.toThrow()
  })
})
