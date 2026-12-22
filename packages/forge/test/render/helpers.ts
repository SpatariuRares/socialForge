/**
 * What the tests share: temporary projects, snapshots of what a step wrote and the fakes of the
 * golden bootstrap (contracts/render/golden/generate.py): HyperFrames, ffmpeg and ffprobe, and the
 * media probe of the reel checks.
 */

import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MemoryProbe, type Runner } from '../../src/media/index.ts'
import type { Call } from '../../../../contracts/render/golden.ts'
import { main as own, type Place } from '../../src/render/cli.ts'
import { BUNDLED, type Done as HfDone, type Spawner } from '../../src/render/hyperframes.ts'

// REELFORGE_SHIM=1 (packages/reelforge, npm run test:compat): the same cases through `reelforge`.
const shim = new URL('../../src/cli/compat.ts', import.meta.url).href
const main: typeof own = process.env.REELFORGE_SHIM === '1' ? (await import(shim)).as('render') : own

export type FileContent = string | { base64: string }

/** The TypeScript twins of the engine's test brand pack (packages/models). */
export const TWINS = fileURLToPath(new URL('../models/fixtures/engine/brand', import.meta.url))

let top: string | null = null
let count = 0

/** A new temporary root with `files` (null: removed; `twins`: the twins copied into that folder). */
export function materialize(files: Record<string, FileContent | null>): string {
  top ??= realpathSync(mkdtempSync(join(tmpdir(), 'render-test-')))
  const root = join(top, `case-${++count}`)
  mkdirSync(root, { recursive: true })
  for (const [name, data] of Object.entries(files)) {
    if (name === 'twins') {
      cpSync(TWINS, join(root, data as string), { recursive: true })
      continue
    }
    const path = join(root, name)
    if (data === null) {
      rmSync(path, { force: true })
      continue
    }
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, typeof data === 'string' ? data : Buffer.from(data.base64, 'base64'))
  }
  return root
}

export function cleanup(): void {
  if (top !== null) rmSync(top, { recursive: true, force: true })
  top = null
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

export function shown(data: Buffer, root: string): FileContent {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replaceAll(root, '<ROOT>')
  } catch {
    return { base64: data.toString('base64') }
  }
}

export function changes(before: Map<string, Buffer>, after: Map<string, Buffer>, root: string): { written: Record<string, FileContent>; removed: string[] } {
  const written: Record<string, FileContent> = {}
  // A zip of a delivery is listed whenever it is there: its bytes follow the clock (golden/generate.py).
  for (const [name, data] of after) if (!before.get(name)?.equals(data) || name.endsWith('.zip')) written[name] = shown(data, root)
  const removed = [...before.keys()].filter((name) => !after.has(name)).sort()
  return { written, removed }
}

/** What the fake ffmpeg writes: the text, or a JPEG of 1080×1350 pixels with the text as its
 * comment. */
function fakeOutput(text: string, target: string): Buffer {
  const body = Buffer.from(text)
  if (!target.endsWith('.jpg')) return body
  const size = Buffer.alloc(2)
  size.writeUInt16BE(body.length + 2)
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xfe]), size, body, Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x05, 0x46, 0x04, 0x38, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9])])
}

/** The fakes of a step, recording each command in `calls`. */
export function fakes(env: Record<string, string>, calls: Call[]): { hyperframes: Spawner; runner: Runner; probe: MemoryProbe } {
  const hyperframes: Spawner = async (args, cwd) => {
    calls.push({ argv: ['npx', '--yes', `hyperframes@${BUNDLED}`, ...args], cwd })
    let stdout = ''
    let status = 0
    if (args[0] === 'check') {
      stdout = env.FAKE_CHECK ?? '{"layout": {"findings": []}}'
      status = Number(env.FAKE_CHECK_EXIT ?? '0')
    } else if (args[0] === 'render') {
      const target = resolve(cwd, args[args.indexOf('--output') + 1]!)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, `MP4 ${basename(cwd)}\n`)
    } else if (args[0] === 'snapshot') {
      const times = args[args.indexOf('--at') + 1]!.split(',')
      const output = resolve(cwd, args[args.indexOf('--output') + 1]!)
      mkdirSync(output, { recursive: true })
      times.forEach((at, n) => writeFileSync(join(output, `frame-${String(n + 1).padStart(4, '0')}.png`), `PNG ${at}\n`))
    }
    return { status, stdout, stderr: '' } satisfies HfDone
  }
  const runner: Runner = async (args) => {
    const cwd = process.cwd()
    calls.push({ argv: [...args], cwd })
    let stdout = ''
    if (args[0] === 'ffprobe') {
      let data: Buffer | null = null
      try {
        data = readFileSync(resolve(cwd, args[args.length - 1]!))
      } catch {
        data = null
      }
      stdout = (data && data.subarray(0, 8).toString() === 'seconds=' ? data.subarray(8).toString().trim() : '7.5') + '\n'
    } else {
      const source = args[args.indexOf('-i') + 1]!
      const target = resolve(cwd, args[args.length - 1]!)
      writeFileSync(target, fakeOutput(`FFMPEG ${basename(source)} ${basename(target)}\n`, target))
    }
    return { stdout: Buffer.from(stdout), stderr: Buffer.alloc(0) }
  }
  return { hyperframes, runner, probe: new MemoryProbe({ audio: false }) }
}

export interface Ran {
  stdout: string
  stderr: string
  exit: number
  calls: Call[]
}

/** `forge-render <argv>` in `cwd` (the process moves there), with the fakes of the golden
 * bootstrap and the step's `env`. */
export async function cli(argv: string[], cwd: string, env: Record<string, string> = {}, extra: Partial<Place> = {}): Promise<Ran> {
  let stdout = ''
  let stderr = ''
  const calls: Call[] = []
  const before = process.cwd()
  process.chdir(cwd)
  try {
    const { hyperframes, runner, probe } = fakes(env, calls)
    const place: Place = { cwd, hyperframes, runner, probe, env: { ...env }, slideBase: (source) => `golden-base ${basename(source)}`, slideText: (text) => text.replaceAll(cwd, '<ROOT>'), ...extra }
    const exit = await main(argv, { stdout: (text) => void (stdout += text), stderr: (text) => void (stderr += text) }, place)
    return { stdout, stderr, exit, calls }
  } finally {
    process.chdir(before)
  }
}
