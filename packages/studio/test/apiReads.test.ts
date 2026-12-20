// Every API read answers Studio's own page on this machine only: a page whose
// name was rebound to 127.0.0.1, or another site, cannot read the calendar or
// the media of the posts. The web app itself is served as before.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStudioServer } from '../server/app'
import { createMediaReader } from '../server/publishing/postMedia'

let root: string
let server: Server
let port: number

function file(path: string, text: string): void {
  mkdirSync(join(root, path, '..'), { recursive: true })
  writeFileSync(join(root, path), text)
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'studio-reads-'))
  file('content/approved/2026-12-21-moss/copy.json', JSON.stringify({ caption: 'Moss.' }))
  file('renders/moss/image.jpg', 'the image')
  file('static/index.html', '<html>Studio</html>')
  const media = createMediaReader({ files: { contentDir: join(root, 'content'), rendersDir: join(root, 'renders') } })
  server = createStudioServer({ staticDir: join(root, 'static'), media, findPreview: async () => join(root, 'renders/moss/image.jpg') })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(root, { recursive: true, force: true })
})

function get(path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, headers }, (response) => {
      let body = ''
      response.on('data', (chunk) => (body += chunk))
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }))
    })
      .on('error', reject)
      .end()
  })
}

const CF = 'cf=approved/2026-12-21-moss'
const READS = [
  '/api/calendar',
  '/api/profiles',
  '/api/preview?id=x',
  `/api/post-media?${CF}&format=image`,
  `/api/media?${CF}&file=image.jpg`,
  `/api/export?${CF}&format=image`,
]

describe('the API reads', () => {
  it.each(READS)('refuse %s addressed to another host name, with nothing of the post', async (path) => {
    const response = await get(path, { host: `evil.example:${port}` })

    expect(response.status).toBe(403)
    expect(JSON.parse(response.body)).toEqual({ error: 'Studio answers a loopback host name only' })
  })

  it.each(READS)('refuse %s asked by another web page', async (path) => {
    const response = await get(path, { origin: 'http://evil.example' })

    expect(response).toEqual({ status: 403, body: JSON.stringify({ error: 'Cross-origin request' }) })
  })

  it.each(READS)('answer %s to Studio on 127.0.0.1 and localhost', async (path) => {
    expect((await get(path)).status).toBe(200)
    expect((await get(path, { host: `localhost:${port}`, origin: `http://localhost:${port}` })).status).toBe(200)
  })

  it('leave the web app served whatever the host name', async () => {
    expect(await get('/', { host: `evil.example:${port}` })).toEqual({ status: 200, body: '<html>Studio</html>' })
  })
})
