import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'

const packageDir = fileURLToPath(new URL('..', import.meta.url))
let server: Server
let staticDir: string
let baseUrl: string

beforeEach(async () => {
  staticDir = await mkdtemp(join(tmpdir(), 'studio-favicon-'))
  // Vite copies public/ into the build as is.
  await copyFile(join(packageDir, 'public/favicon.svg'), join(staticDir, 'favicon.svg'))
  server = createStudioServer({ staticDir })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(staticDir, { recursive: true, force: true })
})

describe('favicon', () => {
  it('is an SVG file the page links to', async () => {
    const page = await readFile(join(packageDir, 'index.html'), 'utf8')
    expect(page).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg" />')
    const response = await fetch(`${baseUrl}/favicon.svg`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/svg+xml')
  })

  it('answers the browser default /favicon.ico with the SVG, not a 404', async () => {
    const response = await fetch(`${baseUrl}/favicon.ico`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/svg+xml')
    expect(await response.text()).toContain('<svg')
  })
})
