// A case of contracts/reelforge on disk and `reelforge <argv>` run on it in process, with the
// environment ReelForge had (PATH the system folders and ffmpeg's, HOME under the root, SHELL
// /bin/sh: no Provider CLI is found) set on process.env for the step, and the files it wrote.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import type { FileContent } from '../../../../contracts/reelforge/golden.ts'
import { main, type Place } from '../../src/cli/cli.ts'

const roots: string[] = []

export function cleanup(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
}

export function materialize(files: Record<string, FileContent>): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'reelforge-')))
  roots.push(root)
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(root, name, '..'), { recursive: true })
    writeFileSync(join(root, name), typeof content === 'string' ? content : Buffer.from(content.base64, 'base64'))
  }
  return root
}

export function snapshot(root: string, folder = root, found = new Map<string, Buffer>()): Map<string, Buffer> {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) snapshot(root, path, found)
    else found.set(relative(root, path), readFileSync(path))
  }
  return found
}

export function shown(data: Buffer, root: string): FileContent {
  const text = data.toString('utf8')
  return Buffer.from(text, 'utf8').equals(data) ? text.replaceAll(root, '<ROOT>') : { base64: data.toString('base64') }
}

export function changes(before: Map<string, Buffer>, after: Map<string, Buffer>, root: string): { written: Record<string, FileContent>; removed: string[] } {
  const written: Record<string, FileContent> = {}
  for (const [name, data] of after) if (!before.get(name)?.equals(data)) written[name] = shown(data, root)
  return { written, removed: [...before.keys()].filter((name) => !after.has(name)).sort() }
}

export interface Done {
  stdout: string
  stderr: string
  exit: number
}

/** The environment of ReelForge's steps, for the root. */
export function caseEnv(root: string): Record<string, string> {
  const ffmpeg = ['/opt/homebrew/bin', '/usr/local/bin'].find((folder) => statSafe(join(folder, 'ffmpeg')))
  return { PATH: ['/usr/bin', '/bin', ...(ffmpeg ? [ffmpeg] : [])].join(':'), HOME: join(root, 'home'), SHELL: '/bin/sh', LANG: 'C.UTF-8', TZ: 'UTC' }
}

function statSafe(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** `reelforge <argv>` in `cwd` (the process moves there) with `env` over process.env. */
export async function cli(argv: string[], cwd: string, env: Record<string, string>, place: Partial<Place> = {}): Promise<Done> {
  let stdout = ''
  let stderr = ''
  const before = process.cwd()
  const saved = { ...process.env }
  for (const key of Object.keys(process.env)) if (key.startsWith('FORGE_') || key.startsWith('GIT_')) delete process.env[key]
  Object.assign(process.env, env)
  process.chdir(cwd)
  try {
    const exit = await main(argv, { stdout: (text) => void (stdout += text), stderr: (text) => void (stderr += text) }, { cwd, ...place })
    return { stdout, stderr, exit }
  } finally {
    process.chdir(before)
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]
    Object.assign(process.env, saved)
  }
}
