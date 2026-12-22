// Every case of contracts/presenter/golden/: the command cases through main() on a temporary
// copy of their project, the library cases through the functions. A written text file (a fit
// file, JSON) must match byte for byte; a written image is compared on its decoded pixels, with
// the tolerance of contracts/presenter/README.md (TOLERANCE).
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { brand } from '../../../src/project/index.ts'
import { afterAll, describe, expect, it } from 'vitest'
import type { CommandCase, FileContent, LibraryCases, RawArray } from '../../../../../contracts/presenter/golden.ts'
import * as blinks from '../../../src/reel/presenter/blinks.ts'
import { main as own } from '../../../src/reel/presenter/cli.ts'
import { PresenterError } from '../../../src/reel/presenter/errors.ts'
import { read } from '../../../src/reel/presenter/image.ts'
import { TOOLS } from '../../../src/reel/presenter/outfit.ts'
import { resize, resizeFloat, type Filter } from '../../../src/reel/presenter/pillow.ts'
import * as presenter from '../../../src/reel/presenter/presenter.ts'

// REELFORGE_SHIM=1 (packages/reelforge, npm run test:compat): the same cases through `reelforge`.
const shim = new URL('../../../src/cli/compat.ts', import.meta.url).href
const main: typeof own = process.env.REELFORGE_SHIM === '1' ? (await import(shim)).as('presenter') : own

/** The largest difference allowed on a channel of a pixel of a written image. */
export const TOLERANCE = 0

const GOLDEN = fileURLToPath(new URL('../../../../../contracts/presenter/golden/', import.meta.url))
const top = realpathSync(mkdtempSync(join(tmpdir(), 'presenter-golden-')))
let count = 0
afterAll(() => rmSync(top, { recursive: true, force: true }))

function bytes(content: FileContent): Buffer {
  return typeof content === 'string' ? Buffer.from(content, 'utf8') : readFileSync(join(GOLDEN, content.file))
}

function snapshot(root: string, found = new Map<string, Buffer>(), prefix = ''): Map<string, Buffer> {
  for (const entry of readdirSync(join(root, prefix))) {
    const name = prefix ? `${prefix}/${entry}` : entry
    const path = join(root, name)
    if (statSync(path).isDirectory()) snapshot(root, found, name)
    else found.set(name, readFileSync(path))
  }
  return found
}

const IMAGE = /\.(png|jpe?g|webp)$/i

/** The pixels of an image file as RGBA, or null if it is not one. */
async function pixels(data: Buffer): Promise<{ width: number; height: number; data: Buffer } | null> {
  try {
    const { data: raw, info } = await sharp(data).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    return { width: info.width, height: info.height, data: raw }
  } catch {
    return null
  }
}

/** The largest per-channel difference of two images, or null when they are not both images of
 * the same size (then the bytes must match). */
async function difference(found: Buffer, expected: Buffer): Promise<number | null> {
  const [a, b] = [await pixels(found), await pixels(expected)]
  if (!a || !b || a.width !== b.width || a.height !== b.height) return null
  let most = 0
  for (let i = 0; i < a.data.length; i++) most = Math.max(most, Math.abs(a.data[i]! - b.data[i]!))
  return most
}

function materialize(found: CommandCase): string {
  const root = join(top, `case-${++count}`)
  mkdirSync(root)
  for (const [name, content] of Object.entries(found.files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), bytes(content))
  }
  for (const name of found.dirs ?? []) mkdirSync(join(root, name), { recursive: true })
  return root
}

describe('the command cases of golden/commands.json', () => {
  const cases = JSON.parse(readFileSync(join(GOLDEN, 'commands.json'), 'utf8')) as CommandCase[]
  for (const found of cases) {
    it(`${found.argv[0]}: ${found.case}`, async () => {
      const root = materialize(found)
      const before = snapshot(root)
      let stdout = ''
      let stderr = ''
      const exit = await main(found.argv, { stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) }, { cwd: join(root, found.cwd), tools: TOOLS })
      const stable = (text: string): string => text.replaceAll(root, '<ROOT>')
      expect({ stdout: stable(stdout), stderr: stable(stderr), exit }).toEqual({ stdout: found.expected.stdout, stderr: found.expected.stderr, exit: found.expected.exit })
      const after = snapshot(root)
      const written = [...after].filter(([name, data]) => !before.get(name)?.equals(data))
      expect(written.map(([name]) => name).sort()).toEqual(Object.keys(found.expected.written).sort())
      for (const [name, data] of written) {
        const expected = found.expected.written[name]!
        if (typeof expected === 'string' && !IMAGE.test(name)) {
          expect(stable(data.toString('utf8')), name).toBe(expected)
          continue
        }
        const want = bytes(expected)
        const most = IMAGE.test(name) ? await difference(data, want) : null
        if (most === null) expect(data.equals(want), `${name}: the same bytes`).toBe(true)
        else expect(most, `${name}: the largest difference on a channel`).toBeLessThanOrEqual(TOLERANCE)
      }
      expect([...before.keys()].filter((name) => !after.has(name)).sort()).toEqual(found.expected.removed ?? [])
    })
  }
})

const library = JSON.parse(readFileSync(join(GOLDEN, 'library.json'), 'utf8')) as LibraryCases

function raw(array: RawArray): Uint8Array | Float32Array {
  const data = Buffer.from(array.data, 'base64')
  const copy = new Uint8Array(data)
  return array.dtype === 'float32' ? new Float32Array(copy.buffer) : copy
}

describe('Pillow resize of golden/library.json', () => {
  for (const found of library.resample) {
    const [h, w] = found.input.shape as [number, number]
    it(`${found.mode} ${w}×${h} → ${found.size.join('×')} ${found.filter}`, () => {
      const [width, height] = found.size
      const input = raw(found.input)
      const filter = found.filter as Filter
      if (found.mode === 'F') {
        const out = resizeFloat({ width: w, height: h, data: input as Float32Array }, width, height, filter)
        const want = raw(found.output) as Float32Array
        let ulps = 0
        const bits = (x: number): number => new Int32Array(new Float32Array([x]).buffer)[0]!
        for (let i = 0; i < want.length; i++) ulps = Math.max(ulps, Math.abs(bits(out.data[i]!) - bits(want[i]!)))
        // One float32 ulp: see the approved differences of contracts/presenter/README.md.
        expect(ulps).toBeLessThanOrEqual(1)
        return
      }
      const channels = found.mode === 'L' ? 1 : found.mode.length
      const out = resize({ width: w, height: h, channels, data: input as Uint8Array }, width, height, filter)
      expect(Buffer.from(out.data).equals(Buffer.from(raw(found.output) as Uint8Array))).toBe(true)
    })
  }
})

describe('the decoding of golden/library.json', () => {
  for (const found of library.decode) {
    it(`${found.name} decodes as Pillow decodes it`, async () => {
      const path = join(top, `decode-${found.name}`)
      writeFileSync(path, bytes(found.file))
      const mine = await read(path, 3)
      const theirs = await sharp(bytes(found.rgb)).raw().toBuffer()
      let most = 0
      for (let i = 0; i < theirs.length; i++) most = Math.max(most, Math.abs(mine.data[i]! - theirs[i]!))
      expect(most).toBe(0)
    })
  }
})

describe('blinks.track of golden/library.json', () => {
  for (const found of library.blinks) {
    it(`seed ${JSON.stringify(found.seed)}, ${found.seconds} s, starts ${found.starts.join(', ')}`, () => {
      expect(blinks.track(found.seed, found.seconds, found.starts)).toEqual(found.track)
    })
  }
})

describe('presenter.talking and blinks.eyelids of golden/library.json', () => {
  for (const found of library.talking) {
    it(found.case, async () => {
      const root = join(top, `talking-${++count}`)
      mkdirSync(join(root, 'presenter', 'base'), { recursive: true })
      writeFileSync(join(root, 'presenter', 'base', 'mouth-fit-spiega.json'), bytes(found.fit))
      // Any 260×420 PNG: only its header is read.
      writeFileSync(join(root, 'presenter', 'base', 'spiega.png'), await sharp({ create: { width: 260, height: 420, channels: 4, background: '#0000' } }).png().toBuffer())
      const who: brand.Presenter = {
        folder: join(root, 'presenter'),
        base_outfit: 'base',
        poses: ['ciao', 'spiega'],
        expression_sheets: [],
        roles: new Map(),
        talking: new Map([['base', ['spiega']]]),
      }
      const stable = (text: string): string => text.replaceAll(root, '<ROOT>')
      const attempt = (call: () => unknown): unknown => {
        try {
          return call()
        } catch (error) {
          if (error instanceof PresenterError) return { error: stable(error.message) }
          throw error
        }
      }
      const talking = attempt(() => {
        const value = presenter.talking(who, 'base', 'spiega', root)
        return value && { ...value, mouths: value.mouths.map(([viseme, patch]) => [viseme, { ...patch, src: stable(patch.src) }]) }
      })
      const eyelids = attempt(() => {
        const value = blinks.eyelids(who, 'base', 'spiega', root)
        return value && { ...value, src: stable(value.src) }
      })
      expect({ talking, eyelids }).toEqual(found.expected)
    })
  }
})
