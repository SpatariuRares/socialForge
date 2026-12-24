import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { readProjectCalendar } from '../server/publishing/project'
import { exampleContentDir } from './contract'

let server: Server
let staticDir: string
let baseUrl: string

beforeEach(async () => {
  staticDir = await mkdtemp(join(tmpdir(), 'studio-static-'))
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>Studio</title>')
  server = createStudioServer({ staticDir })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(staticDir, { recursive: true, force: true })
})

describe('Studio server', () => {
  it('returns an empty calendar from the calendar endpoint', async () => {
    const response = await fetch(`${baseUrl}/api/calendar`)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/application\/json/)
    expect(await response.json()).toEqual({ posts: [] })
  })

  it('serves the web app page at the root', async () => {
    const response = await fetch(`${baseUrl}/`)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/text\/html/)
    expect(await response.text()).toContain('<title>Studio</title>')
  })

  it.each(['/ideas', '/publishing', '/analytics', '/voice', '/community', '/research', '/distribution'])(
    'serves the web app page at the area route %s',
    async (path) => {
      const response = await fetch(`${baseUrl}${path}`)

      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toMatch(/text\/html/)
      expect(await response.text()).toContain('<title>Studio</title>')
    },
  )

  it('serves the web app page at the settings route', async () => {
    const response = await fetch(`${baseUrl}/settings`)

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<title>Studio</title>')
  })

  it('answers 404 for a page that is not an area', async () => {
    const response = await fetch(`${baseUrl}/reports`)

    expect(response.status).toBe(404)
  })

  it('answers 404 for an unknown API route', async () => {
    const response = await fetch(`${baseUrl}/api/unknown`)

    expect(response.status).toBe(404)
  })

  it('does not serve files outside the static folder', async () => {
    const response = await fetch(`${baseUrl}/..%2f..%2fetc%2fpasswd`)

    expect(response.status).toBe(404)
  })
})

describe('Studio server with a project', () => {
  it('serves the posts of the project content folder from the calendar endpoint', async () => {
    const projectServer = createStudioServer({
      staticDir,
      loadCalendar: () => readProjectCalendar({ contentDir: exampleContentDir }),
    })
    await new Promise<void>((resolve) => projectServer.listen(0, '127.0.0.1', resolve))
    try {
      const port = (projectServer.address() as AddressInfo).port
      const response = await fetch(`http://127.0.0.1:${port}/api/calendar`)

      expect(response.status).toBe(200)
      expect((await response.json()).posts).toEqual([
        expect.objectContaining({ cf: 'published/2026-12-20-example-image', kind: 'image', date: '2026-12-20', state: 'published', dateSource: 'publication' }),
        expect.objectContaining({ cf: 'approved/2026-12-22-example-reel', kind: 'reel', date: '2026-12-22', state: 'planned', dateSource: 'folder' }),
        expect.objectContaining({ cf: 'drafts/2026-12-23-example-carousel', kind: 'carousel', date: '2026-12-23', state: 'planned', dateSource: 'folder' }),
      ])
    } finally {
      await new Promise<void>((resolve) => projectServer.close(() => resolve()))
    }
  })
})
