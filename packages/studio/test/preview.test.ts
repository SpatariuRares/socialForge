import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStudioServer } from '../server/app'
import { findPreview } from '../server/publishing/preview'
import { calendarId } from '../shared/postIdentity'

let root: string
let server: Server
let baseUrl: string

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'studio-preview-'))
  const rendersDir = join(root, 'renders')
  for (const [path, text] of Object.entries({
    'renders/evergreen/post-1.jpg': 'first slide',
    'renders/evergreen/image.jpg': 'image',
    'renders/one-image/image.jpg': 'only image',
    'renders/no-still/reel.mp4': 'video',
    'secret/post-1.jpg': 'outside the renders folder',
    'renders/post-1.jpg': 'not in a post folder',
    'renders/upper-case/POST-1.JPG': 'upper-case slide',
  })) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  server = createStudioServer({ staticDir: join(root, 'static'), findPreview: (id) => findPreview(rendersDir, id) })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(root, { recursive: true, force: true })
})

describe('GET /api/preview', () => {
  it('serves the first carousel slide of a post, else its image', async () => {
    const slide = await fetch(`${baseUrl}/api/preview?id=evergreen`)
    expect(slide.status).toBe(200)
    expect(slide.headers.get('content-type')).toBe('image/jpeg')
    expect(await slide.text()).toBe('first slide')

    const image = await fetch(`${baseUrl}/api/preview?id=one-image`)
    expect(await image.text()).toBe('only image')
  })

  it('finds the preview of a calendar post by its id, its folder with or without the date', async () => {
    const dated = await fetch(`${baseUrl}/api/preview?id=${encodeURIComponent(calendarId('scheduled/2026-12-21-evergreen', 'carousel'))}`)
    expect(await dated.text()).toBe('first slide')
    const project = await fetch(`${baseUrl}/api/preview?id=${encodeURIComponent(calendarId('drafts/one-image', 'image'))}`)
    expect(project.headers.get('content-type')).toBe('image/jpeg')
    expect(await project.text()).toBe('only image')
  })

  it('answers 404 for a post without a still, an unknown post, or a path that leaves the renders folder', async () => {
    for (const path of [
      'no-still',
      'unknown',
      'upper-case',
      '..%2Fsecret',
      '%2e%2e%2Fsecret',
      '%2e%2e',
      '.',
      '..%5Csecret',
      '%2Fetc',
      'evergreen%2F..%2F..%2Fsecret',
      '..%2Fsecret%23carousel',
      '',
    ]) {
      const response = await fetch(`${baseUrl}/api/preview?id=${path}`)
      expect(response.status, path).toBe(404)
      expect(await response.text(), path).not.toMatch(/outside|not in a post/)
    }
  })

  it('answers 404 when no renders folder is configured', async () => {
    const bare = createStudioServer({ staticDir: join(root, 'static') })
    await new Promise<void>((resolve) => bare.listen(0, '127.0.0.1', resolve))
    const response = await fetch(`http://127.0.0.1:${(bare.address() as AddressInfo).port}/api/preview?id=evergreen`)
    await new Promise<void>((resolve) => bare.close(() => resolve()))

    expect(response.status).toBe(404)
  })
})
