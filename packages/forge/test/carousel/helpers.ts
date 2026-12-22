import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { main as own } from '../../src/carousel/cli.ts'

// REELFORGE_SHIM=1 (packages/reelforge, npm run test:compat): the same cases through `reelforge`.
const shim = new URL('../../src/cli/compat.ts', import.meta.url).href
const main: typeof own = process.env.REELFORGE_SHIM === '1' ? (await import(shim)).as('reader-test') : own

/** A temporary root with `files`, removed at the end of the test. */
export function materialize(files: Record<string, string | null | undefined>, root = realpathSync(mkdtempSync(join(tmpdir(), 'reader-test-')))): string {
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
  const text = new TextDecoder('utf-8', { fatal: true })
  try {
    return text.decode(data).replaceAll(root, '<ROOT>')
  } catch {
    return { base64: data.toString('base64') }
  }
}

export interface Done {
  stdout: string
  stderr: string
  exit: number
}

export const FIXED = new Date('2026-12-22T10:00:00Z')

/** `forge-reader-test <argv>` in `cwd` (the process moves there, as a command runs in its folder). */
export async function cli(argv: string[], cwd: string, stdin = ''): Promise<Done> {
  let stdout = ''
  let stderr = ''
  const before = process.cwd()
  process.chdir(cwd)
  try {
    const exit = await main(argv, { stdout: (text) => void (stdout += text), stderr: (text) => void (stderr += text) }, { cwd, stdin: async () => stdin, now: () => FIXED })
    return { stdout, stderr, exit }
  } finally {
    process.chdir(before)
  }
}

/** What changed between two snapshots: the files written (new or changed) and removed. */
export function changes(before: Map<string, Buffer>, after: Map<string, Buffer>, root: string): { written: Record<string, unknown>; removed: string[] } {
  const written: Record<string, unknown> = {}
  for (const [name, data] of after) if (!before.get(name)?.equals(data)) written[name] = shown(data, root)
  const removed = [...before.keys()].filter((name) => !after.has(name)).sort()
  return { written, removed }
}
