import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStudioServer } from '../server/app'
import { createMediaReader } from '../server/publishing/postMedia'
import { exportUrl, postMediaUrl, type PostMedia } from '../shared/postMedia'
import { needsSymlinks } from './symlinks'

let root: string
let server: Server
let baseUrl: string

const LONG = 'approved/2026-12-21-skill-github-dicembre'
const CAPTION = 'Twelve skills from GitHub.\n\nSave it for later. #github #skills\n'

function file(path: string, text: string): void {
  mkdirSync(join(root, path, '..'), { recursive: true })
  writeFileSync(join(root, path), text)
}

beforeEach(async (context) => {
  needsSymlinks(context)
  root = mkdtempSync(join(tmpdir(), 'studio-export-'))
  for (let number = 1; number <= 12; number++) {
    file(`content/${LONG}/post-${number}.${number === 7 ? 'mp4' : 'jpg'}`, `slide ${number}`)
  }
  file(`content/${LONG}/copy.json`, JSON.stringify({ title: 'Skill GitHub' }))
  file(`content/${LONG}/caption.txt`, CAPTION)
  file(`content/${LONG}/notes.txt`, 'not a slide')
  file(`content/${LONG}/Post-13.jpg`, 'not a rendered name')
  file('content/approved/2026-12-22-gap/post-1.jpg', 'one')
  file('content/approved/2026-12-22-gap/post-3.jpg', 'three')
  file('content/approved/2026-12-23-reel/reel.mp4', 'reel bytes')
  file('outside/secret.jpg', 'secret')
  file('content/approved/2026-12-24-leaky/post-2.jpg', 'fine')
  symlinkSync(join(root, 'outside/secret.jpg'), join(root, 'content/approved/2026-12-24-leaky/post-1.jpg'))

  const media = createMediaReader({ files: { contentDir: join(root, 'content') } })
  server = createStudioServer({ staticDir: join(root, 'static'), media })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(root, { recursive: true, force: true })
})

interface ZipEntry {
  name: string
  data: string
}

/** The entries of a stored ZIP, by its central directory, each checked against its local header and CRC. */
function readZip(zip: Buffer): ZipEntry[] {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  expect(end).toBeGreaterThanOrEqual(0)
  const count = zip.readUInt16LE(end + 10)
  let at = zip.readUInt32LE(end + 16)
  const entries: ZipEntry[] = []
  for (let index = 0; index < count; index++) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50)
    expect(zip.readUInt16LE(at + 10)).toBe(0) // stored
    const crc = zip.readUInt32LE(at + 16)
    const size = zip.readUInt32LE(at + 20)
    const nameLength = zip.readUInt16LE(at + 28)
    const extra = zip.readUInt16LE(at + 30)
    const comment = zip.readUInt16LE(at + 32)
    const local = zip.readUInt32LE(at + 42)
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength)
    expect(zip.readUInt32LE(local)).toBe(0x04034b50)
    expect(zip.readUInt32LE(local + 14)).toBe(crc)
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    const data = zip.subarray(start, start + size)
    expect(crc32(data)).toBe(crc)
    entries.push({ name, data: data.toString('utf8') })
    at += 46 + nameLength + extra + comment
  }
  return entries
}

describe('GET /api/export', () => {
  it('downloads a carousel as one ZIP named by post, exactly its slides in order, numbered', async () => {
    const response = await fetch(`${baseUrl}${exportUrl([LONG], 'carousel')}`)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/zip')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="2026-12-21-skill-github-dicembre.zip"')
    const entries = readZip(Buffer.from(await response.arrayBuffer()))
    expect(entries.map((entry) => entry.name)).toEqual([
      '01.jpg', '02.jpg', '03.jpg', '04.jpg', '05.jpg', '06.jpg', '07.mp4', '08.jpg', '09.jpg', '10.jpg', '11.jpg', '12.jpg',
    ])
    expect(entries.map((entry) => entry.data)).toEqual(Array.from({ length: 12 }, (_, index) => `slide ${index + 1}`))
  })

  it('downloads a reel as its video, named by post', async () => {
    const response = await fetch(`${baseUrl}${exportUrl(['approved/2026-12-23-reel'], 'reel')}`)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('video/mp4')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="2026-12-23-reel.mp4"')
    expect(await response.text()).toBe('reel bytes')
  })

  it('refuses a carousel with a slide missing or outside the trusted media roots, naming it, and sends no file', async () => {
    for (const [cf, problem] of [
      ['approved/2026-12-22-gap', 'post-2 is missing.'],
      ['approved/2026-12-24-leaky', 'post-1.jpg is outside the trusted media folders.'],
      ['approved/2026-12-25-none', 'No slides: post-1.jpg is missing.'],
      ['../outside', 'No slides: post-1.jpg is missing.'],
    ]) {
      const response = await fetch(`${baseUrl}${exportUrl([cf], 'carousel')}`)
      expect(response.status, cf).toBe(409)
      expect(response.headers.get('content-type'), cf).toMatch(/^application\/json/)
      const body = await response.text()
      expect(JSON.parse(body), cf).toEqual({ error: problem })
      expect(body).not.toMatch(/secret/)
    }
  })

  it('answers 400 without a known format, and 404 without a media reader', async () => {
    expect((await fetch(`${baseUrl}/api/export?cf=${LONG}`)).status).toBe(400)

    const bare = createStudioServer({ staticDir: join(root, 'static') })
    await new Promise<void>((resolve) => bare.listen(0, '127.0.0.1', resolve))
    const port = (bare.address() as AddressInfo).port
    expect((await fetch(`http://127.0.0.1:${port}${exportUrl([LONG], 'carousel')}`)).status).toBe(404)
    await new Promise<void>((resolve) => bare.close(() => resolve()))
  })
})

describe('the caption to copy', () => {
  it('is the caption file of the post, whole', async () => {
    const response = await fetch(`${baseUrl}${postMediaUrl([LONG], 'carousel')}`)
    const media = (await response.json()) as PostMedia

    expect(media.caption?.text).toBe(CAPTION.trim())
  })
})
