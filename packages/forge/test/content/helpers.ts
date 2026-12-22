/**
 * What the tests share: temporary projects, snapshots of what a step wrote, and the fakes of the
 * golden bootstrap (contracts/content/golden/generate.py): the Renderer, the repository hook and
 * the stamp of the zip members.
 */

import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { composed, modelOf, openScope } from '../../src/models/index.ts'
import { pypath } from '../../src/project/index.ts'
import { main as own, type Place } from '../../src/content/cli.ts'
import * as handoff from '../../src/content/handoff.ts'
import * as postFormats from '../../src/content/post-formats.ts'
import type { Renderer } from '../../src/content/renderer.ts'
import type { OnTransition } from '../../src/content/states.ts'

// REELFORGE_SHIM=1 (packages/reelforge, npm run test:compat): the same cases through `reelforge`.
const shim = new URL('../../src/cli/compat.ts', import.meta.url).href
const main: typeof own = process.env.REELFORGE_SHIM === '1' ? (await import(shim)).as('content') : own

/** A temporary root with `files`. */
export function materialize(files: Record<string, string | null | undefined>, root = realpathSync(mkdtempSync(join(tmpdir(), 'content-')))): string {
  for (const [name, text] of Object.entries(files)) {
    const path = join(root, name)
    if (text === null || text === undefined) {
      rmSync(path, { force: true })
      continue
    }
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
  return root
}

/** The files under `root` by path, as bytes. */
export function snapshot(root: string): Map<string, Buffer> {
  const found = new Map<string, Buffer>()
  const walk = (folder: string, prefix: string): void => {
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name)
      const shown = prefix ? `${prefix}/${name}` : name
      if (statSync(path).isDirectory()) walk(path, shown)
      else found.set(shown, readFileSync(path))
    }
  }
  walk(root, '')
  return found
}

/** A file's content as the golden files keep it: text with <ROOT>, or base64. */
export function shown(data: Buffer, root: string): string | { base64: string } {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replaceAll(root, '<ROOT>')
  } catch {
    return { base64: data.toString('base64') }
  }
}

/** What changed between two snapshots: the files written (new or changed) and removed. */
export function changes(before: Map<string, Buffer>, after: Map<string, Buffer>, root: string): { written: Record<string, unknown>; removed: string[] } {
  const written: Record<string, unknown> = {}
  for (const [name, data] of after) if (!before.get(name)?.equals(data)) written[name] = shown(data, root)
  const removed = [...before.keys()].filter((name) => !after.has(name)).sort()
  return { written, removed }
}

const APP0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])

/** The header of a baseline JPEG of that size: SOI, a JFIF APP0 and the SOF0 frame, then EOI. */
export function jpeg(width: number, height: number): Buffer {
  const sof0 = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01])
  return Buffer.concat([Buffer.from([0xff, 0xd8]), APP0, sof0, Buffer.from([0xff, 0xd9])])
}

/** The fake Renderer of the golden bootstrap; `calls` records what it was asked. */
export function fakeRenderer(cwd: string, calls: string[] = []): Renderer {
  const scope = () => openScope(cwd, { cwd, warn: () => {} })
  return {
    async prepare(cf, content, out, formats) {
      calls.push(`prepare ${cf} ${formats.join(',')}`)
      if (formats.includes('carousel')) {
        const page = pypath.join(out, cf, 'carousel', 'index.html')
        mkdirSync(pypath.parent(page), { recursive: true })
        writeFileSync(page, '<div id="root" data-width="1080" data-height="1350"></div>\n')
      }
    },
    async render(cf, content, out, parts) {
      calls.push(`render ${cf} ${parts.join(',')}`)
      const opened = await scope()
      const formats = postFormats.required(cf, content, opened.config)
      const post = composed(cf, opened, content)
      const folder = pypath.join(out, cf)
      mkdirSync(folder, { recursive: true })
      const skipFile = pypath.join(folder, '.fake-skip')
      const skip = new Set(pypath.isFile(skipFile) ? readFileSync(skipFile, 'utf8').split(/\s+/).filter(Boolean) : [])
      const sizeFile = pypath.join(folder, '.fake-size')
      const [width, height] = pypath.isFile(sizeFile) ? readFileSync(sizeFile, 'utf8').trim().split('x').map(Number) : [1080, 1350]
      for (const part of parts) {
        if (skip.has(part)) continue
        if (part === 'carousel') {
          const count = modelOf(post, opened).carousel(post, opened).length
          for (let n = 1; n <= count; n++) writeFileSync(pypath.join(folder, `post-${n}.jpg`), Buffer.concat([jpeg(width!, height!), Buffer.from(`${cf} slide ${n}`)]))
        } else if (part === 'reel') writeFileSync(pypath.join(folder, 'reel.mp4'), `fake reel ${cf}`)
        else if (part === 'image') writeFileSync(pypath.join(folder, 'image.jpg'), Buffer.concat([jpeg(1080, 1350), Buffer.from('image')]))
        else if (part === 'caption') {
          const caption = post.get('caption')
          writeFileSync(pypath.join(folder, 'caption.txt'), (typeof caption === 'string' ? caption : caption ? String(caption) : '').trim() + '\n')
        }
      }
      handoff.write(cf, post, content, folder, opened, { formats })
    },
  }
}

/** The fake repository of the golden bootstrap: ReelForge's `tracked` and `commit_and_push`. */
export const fakeRepository: OnTransition = (event) => {
  const git = pypath.join(event.repo, '.git')
  const untracked = pypath.join(git, 'untracked')
  const tracked = !(pypath.isFile(untracked) ? readFileSync(untracked, 'utf8').split('\n') : []).includes(event.old)
  const paths = tracked ? [event.old, event.new] : [event.new]
  appendFileSync(pypath.join(git, 'commits.log'), `${event.message}: ${paths.join(' ')}\n`)
  const fail = pypath.join(git, 'fail')
  return pypath.isFile(fail) ? readFileSync(fail, 'utf8').trim() : null
}

/** The command hook-check runs in the tests: this package's bin from its sources. */
export const CHECK_COMMAND = [process.execPath, '--no-warnings', '--experimental-strip-types', fileURLToPath(new URL('../../src/content/bin.ts', import.meta.url))]

export interface Done {
  stdout: string
  stderr: string
  exit: number
}

/** `forge-content <argv>` in `cwd` (the process moves there), with the fakes of the golden
 * bootstrap. */
export async function cli(argv: string[], cwd: string, stdin = '', extra: Partial<Place> = {}): Promise<Done> {
  let stdout = ''
  let stderr = ''
  const before = process.cwd()
  process.chdir(cwd)
  try {
    const place: Place = {
      cwd,
      stdin: async () => stdin,
      renderer: fakeRenderer(cwd),
      onTransition: fakeRepository,
      zipStamp: () => ({ date: [2026, 1, 1, 0, 0, 0], mode: 0o100644 }),
      checkCommand: CHECK_COMMAND,
      ...extra,
    }
    const exit = await main(argv, { stdout: (text) => void (stdout += text), stderr: (text) => void (stderr += text) }, place)
    return { stdout, stderr, exit }
  } finally {
    process.chdir(before)
  }
}
