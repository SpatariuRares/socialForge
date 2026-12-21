import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStudioServer } from '../server/app'
import { createMediaReader } from '../server/publishing/postMedia'
import { postMediaUrl, type PostMedia } from '../shared/postMedia'
import { needsSymlinks } from './symlinks'

let root: string
let server: Server
let baseUrl: string

const MOSS = 'approved/2026-12-21-moss'

function file(path: string, text: string): void {
  mkdirSync(join(root, path, '..'), { recursive: true })
  writeFileSync(join(root, path), text)
}

beforeEach(async (context) => {
  needsSymlinks(context)
  root = mkdtempSync(join(tmpdir(), 'studio-media-'))
  file(`content/${MOSS}/copy.json`, JSON.stringify({ caption: 'Moss grows anywhere.\n\nKeep it damp. #moss #green' }))
  file('renders/moss/post-1.jpg', 'slide one')
  file('renders/moss/post-2.mp4', 'slide two video')
  file('renders/moss/post-4.jpg', 'slide four')
  file('renders/moss/reel.mp4', '0123456789')
  file('renders/moss/handoff.json', JSON.stringify({ handoff_version: 1, reel: { cover_ms: 1200 } }))
  file('content/approved/2026-12-21-bare/copy.json', JSON.stringify({}))
  file('outside/secret.jpg', 'secret')
  file('outside/post-1.jpg', 'secret slide')
  file('renders/leaky/post-2.jpg', 'fine')
  symlinkSync(join(root, 'outside/secret.jpg'), join(root, 'renders/leaky/post-1.jpg'))
  symlinkSync(join(root, 'outside'), join(root, 'renders/evil'), 'dir')
  file('delivery/linked/post-1.jpg', 'delivered slide')
  symlinkSync(join(root, 'delivery/linked'), join(root, 'renders/linked'), 'dir')

  const media = createMediaReader({
    files: { contentDir: join(root, 'content'), rendersDir: join(root, 'renders') },
    mediaRoots: [join(root, 'delivery')],
  })
  server = createStudioServer({ staticDir: join(root, 'static'), media })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(root, { recursive: true, force: true })
})

const mediaUrl = (cf: string, name: string) => `${baseUrl}/api/media?cf=${encodeURIComponent(cf)}&file=${encodeURIComponent(name)}`

async function postMedia(cfs: string[], format: 'reel' | 'carousel' | 'image'): Promise<PostMedia> {
  const response = await fetch(`${baseUrl}${postMediaUrl(cfs, format)}`)
  expect(response.status).toBe(200)
  return (await response.json()) as PostMedia
}

describe('GET /api/post-media', () => {
  it('resolves a candidate by its bare id before it has a content folder', async () => {
    const [carousel] = (await postMedia(['moss'], 'carousel')).formats
    if (carousel.format !== 'carousel') throw new Error('unexpected format')
    expect(carousel.slides).toHaveLength(4)
    const last = await fetch(`${baseUrl}${carousel.slides[3].media?.url}`)
    expect(last.status).toBe(200)
    expect(await last.text()).toBe('slide four')
  })

  it('lists every slide in order, the gaps as problems, the other format and the caption with its counts', async () => {
    const media = await postMedia([MOSS], 'carousel')

    expect(media.formats.map((entry) => entry.format)).toEqual(['carousel', 'reel'])
    const [carousel, reel] = media.formats
    if (carousel.format !== 'carousel' || reel.format !== 'reel') throw new Error('unexpected formats')
    expect(carousel.slides.map((slide) => [slide.number, slide.media?.file, slide.media?.kind, slide.problem])).toEqual([
      [1, 'post-1.jpg', 'image', undefined],
      [2, 'post-2.mp4', 'video', undefined],
      [3, undefined, undefined, 'post-3 is missing.'],
      [4, 'post-4.jpg', 'image', undefined],
    ])
    expect(reel).toMatchObject({ video: { file: 'reel.mp4', kind: 'video' }, coverMs: 1200 })
    expect(media.caption).toEqual({
      text: 'Moss grows anywhere.\n\nKeep it damp. #moss #green',
      characters: 48,
      hashtags: 2,
      maxCharacters: 2200,
      maxHashtags: 30,
    })

    const slide = await fetch(`${baseUrl}${carousel.slides[0].media?.url}`)
    expect(slide.headers.get('content-type')).toBe('image/jpeg')
    expect(await slide.text()).toBe('slide one')
  })

  it('puts the post format first, and shows its missing media as a problem', async () => {
    expect((await postMedia([MOSS], 'reel')).formats.map((entry) => entry.format)).toEqual(['reel', 'carousel'])

    const bare = await postMedia(['approved/2026-12-21-bare'], 'reel')
    expect(bare.formats).toEqual([{ format: 'reel', problem: 'reel.mp4 is missing.' }])
    expect(bare.caption).toBeUndefined()
    const carousel = await postMedia(['approved/2026-12-21-bare'], 'carousel')
    expect(carousel.formats).toEqual([{ format: 'carousel', slides: [], problem: 'No slides: post-1.jpg is missing.' }])
  })

  it('shows a slide whose real file is outside the trusted media roots as a problem', async () => {
    const leaky = await postMedia(['scheduled/2026-12-21-leaky'], 'carousel')
    const [carousel] = leaky.formats
    if (carousel.format !== 'carousel') throw new Error('unexpected format')
    expect(carousel.slides.map((slide) => [slide.number, slide.media?.file, slide.problem])).toEqual([
      [1, undefined, 'post-1.jpg is outside the trusted media folders.'],
      [2, 'post-2.jpg', undefined],
    ])

    const evil = await postMedia(['scheduled/2026-12-21-evil'], 'carousel')
    const [escaped] = evil.formats
    if (escaped.format !== 'carousel') throw new Error('unexpected format')
    expect(escaped.slides.every((slide) => slide.media === undefined && slide.problem !== undefined)).toBe(true)
  })

  it('answers 400 without a format', async () => {
    expect((await fetch(`${baseUrl}/api/post-media?cf=${MOSS}`)).status).toBe(400)
  })
})

describe('GET /api/media', () => {
  it('serves a slide and the reel of a post by its folder and a file name', async () => {
    const slide = await fetch(mediaUrl(MOSS, 'post-4.jpg'))
    expect(slide.status).toBe(200)
    expect(await slide.text()).toBe('slide four')

    const reel = await fetch(mediaUrl(MOSS, 'reel.mp4'))
    expect(reel.status).toBe(200)
    expect(reel.headers.get('content-type')).toBe('video/mp4')
    expect(reel.headers.get('accept-ranges')).toBe('bytes')
    expect(reel.headers.get('content-length')).toBe('10')
    expect(await reel.text()).toBe('0123456789')
  })

  it('answers a Range request with 206 and the bytes asked for, so a video seeks', async () => {
    for (const [range, body, contentRange] of [
      ['bytes=2-5', '2345', 'bytes 2-5/10'],
      ['bytes=7-', '789', 'bytes 7-9/10'],
      ['bytes=-3', '789', 'bytes 7-9/10'],
      ['bytes=8-99', '89', 'bytes 8-9/10'],
    ]) {
      const response = await fetch(mediaUrl(MOSS, 'reel.mp4'), { headers: { range } })
      expect(response.status, range).toBe(206)
      expect(response.headers.get('content-range'), range).toBe(contentRange)
      expect(response.headers.get('content-length'), range).toBe(String(body.length))
      expect(await response.text(), range).toBe(body)
    }
    const unsatisfiable = await fetch(mediaUrl(MOSS, 'reel.mp4'), { headers: { range: 'bytes=10-' } })
    expect(unsatisfiable.status).toBe(416)
    expect(unsatisfiable.headers.get('content-range')).toBe('bytes */10')
  })

  it('serves media linked into a configured extra media root', async () => {
    const linked = await fetch(mediaUrl('scheduled/2026-12-21-linked', 'post-1.jpg'))
    expect(linked.status).toBe(200)
    expect(await linked.text()).toBe('delivered slide')
  })

  it('answers 404 for a path that leaves the trusted media roots, by name or by a symbolic link', async () => {
    for (const [cf, name] of [
      [MOSS, '../../outside/secret.jpg'],
      [MOSS, '..%2F..%2Foutside%2Fsecret.jpg'],
      [MOSS, 'copy.json'],
      [MOSS, 'handoff.json'],
      [MOSS, 'post-3.jpg'],
      [MOSS, '/etc/passwd'],
      ['../outside', 'post-1.jpg'],
      ['approved/../../outside', 'post-1.jpg'],
      ['..', 'post-1.jpg'],
      ['', 'post-1.jpg'],
      ['scheduled/2026-12-21-leaky', 'post-1.jpg'],
      ['scheduled/2026-12-21-evil', 'post-1.jpg'],
    ]) {
      const response = await fetch(mediaUrl(cf, name))
      expect(response.status, `${cf} ${name}`).toBe(404)
      expect(await response.text(), `${cf} ${name}`).not.toMatch(/secret/)
    }
  })

  it('answers 404 when the server has no media reader', async () => {
    const bare = createStudioServer({ staticDir: join(root, 'static') })
    await new Promise<void>((resolve) => bare.listen(0, '127.0.0.1', resolve))
    const port = (bare.address() as AddressInfo).port
    expect((await fetch(`http://127.0.0.1:${port}/api/media?cf=${MOSS}&file=post-1.jpg`)).status).toBe(404)
    expect((await fetch(`http://127.0.0.1:${port}/api/post-media?cf=${MOSS}&format=reel`)).status).toBe(404)
    await new Promise<void>((resolve) => bare.close(() => resolve()))
  })
})

describe('the render version of a post', () => {
  it('dates each format by its newest rendered file', async () => {
    const { utimesSync } = await import('node:fs')
    const at = (iso: string) => new Date(iso)
    utimesSync(join(root, 'renders/moss/post-1.jpg'), at('2026-12-18T09:00:00Z'), at('2026-12-18T09:00:00Z'))
    utimesSync(join(root, 'renders/moss/post-2.mp4'), at('2026-12-19T17:42:00Z'), at('2026-12-19T17:42:00Z'))
    utimesSync(join(root, 'renders/moss/post-4.jpg'), at('2026-12-17T08:00:00Z'), at('2026-12-17T08:00:00Z'))
    utimesSync(join(root, 'renders/moss/reel.mp4'), at('2026-12-16T12:00:00Z'), at('2026-12-16T12:00:00Z'))
    const media = await postMedia([MOSS], 'carousel')
    expect(media.formats.map((entry) => [entry.format, entry.renderedAt])).toEqual([
      ['carousel', '2026-12-19T17:42:00.000Z'],
      ['reel', '2026-12-16T12:00:00.000Z'],
    ])
  })

  it('has no render version for a format without rendered files', async () => {
    const media = await postMedia(['approved/2026-12-21-bare'], 'carousel')
    expect(media.formats[0].renderedAt).toBeUndefined()
  })
})
