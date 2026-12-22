// Every case of contracts/project/golden/, run exactly: the command cases through main() on a
// temporary copy of their project, the reader cases through config.load, brand.load and
// brandTexts.load. The golden files are read with pyjson, which keeps Python's 7 and 7.0 apart.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import type { CommandCase, FileContent, Project, ProjectCase } from '../../../../contracts/project/golden.ts'
import * as brand from '../../src/project/brand.ts'
import * as brandTexts from '../../src/project/brand-texts.ts'
import { main as own } from '../../src/project/cli.ts'
import { ConfigError, load } from '../../src/project/config.ts'
import { dumps, type Json } from '../../src/project/py.ts'
import { loads } from '../../src/project/pyjson.ts'

// REELFORGE_SHIM=1 (packages/reelforge, npm run test:compat): the same cases through `reelforge`.
const shim = new URL('../../src/cli/compat.ts', import.meta.url).href
const main: typeof own = process.env.REELFORGE_SHIM === '1' ? (await import(shim)).as('project') : own

const GOLDEN = fileURLToPath(new URL('../../../../contracts/project/golden/', import.meta.url))
const top = realpathSync(mkdtempSync(join(tmpdir(), 'project-golden-')))
const staging = join(top, 'staging')
mkdirSync(staging)
let count = 0
afterAll(() => rmSync(top, { recursive: true, force: true }))

function read<T>(name: string): T {
  return JSON.parse(readFileSync(join(GOLDEN, name), 'utf8')) as T
}

function bytes(content: FileContent): Buffer {
  return typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content.base64, 'base64')
}

function materialize(project: Project): string {
  const root = join(top, `case-${++count}`)
  mkdirSync(root)
  for (const [name, content] of Object.entries(project.files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), bytes(content))
  }
  for (const name of project.dirs ?? []) mkdirSync(join(root, name), { recursive: true })
  return root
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

function content(data: Buffer): FileContent {
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    return text.decode(data)
  } catch {
    return { base64: data.toString('base64') }
  }
}

function stable(text: string, root: string): string {
  const escaped = staging.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(new RegExp(`${escaped}/tmp[A-Za-z0-9_]+`, 'g'), '<STAGING>').replaceAll(root, '<ROOT>')
}

async function command(found: CommandCase): Promise<CommandCase['expected']> {
  const root = materialize(found)
  const cwd = join(root, found.cwd)
  mkdirSync(cwd, { recursive: true })
  const before = snapshot(root)
  let stdout = ''
  let stderr = ''
  const exit = await main(found.argv, { stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) }, { cwd, tmpdir: staging })
  const written: Record<string, FileContent> = {}
  for (const [name, data] of snapshot(root)) {
    if (before.get(name)?.equals(data)) continue
    const value = content(data)
    written[name] = typeof value === 'string' ? stable(value, root) : value
  }
  return { stdout: stable(stdout, root), stderr: stable(stderr, root), exit, written }
}

for (const file of ['info.json', 'provider.json', 'init.json']) {
  describe(file, () => {
    for (const found of read<CommandCase[]>(file)) {
      it(found.case, async () => {
        const got = await command(found)
        expect(got.stdout).toBe(found.expected.stdout)
        expect(got.stderr).toBe(found.expected.stderr)
        expect(got.exit).toBe(found.expected.exit)
        expect(got.written).toEqual(found.expected.written)
      })
    }
  })
}

/** What the readers read, as the generator writes it: paths from <ROOT>, maps and records as
 * objects, in their order. */
function shown(value: unknown, root: string): Json {
  if (typeof value === 'string') return value.replaceAll(root, '<ROOT>')
  if (value === null || value === undefined || typeof value !== 'object') return value as Json
  if (Array.isArray(value)) return value.map((item) => shown(item, root))
  const entries = value instanceof Map ? [...value] : Object.entries(value)
  return new Map(entries.map(([key, item]) => [String(key), shown(item, root)])) as Json
}

describe('project.json', () => {
  const cases = loads(readFileSync(join(GOLDEN, 'project.json'), 'utf8')) as unknown as Array<Map<string, unknown>>
  const plain = read<ProjectCase[]>('project.json')
  plain.forEach((found, index) => {
    it(found.case, () => {
      const root = realpathSync(materialize(found))
      let got: Json
      try {
        const project = load(root)
        const pack = brand.load(project.brand, project.root, () => {})
        const texts = brandTexts.load(project.brand)
        got = new Map([
          ['config', shown(project, root)],
          ['brand', shown(pack, root)],
          ['texts', shown(texts, root)],
        ]) as Json
      } catch (error) {
        if (!(error instanceof ConfigError || error instanceof brandTexts.BrandError)) throw error
        got = new Map([['error', error.message.replaceAll(root, '<ROOT>')]]) as Json
      }
      expect(dumps(got, 2)).toBe(dumps(cases[index]!.get('expected') as Json, 2))
    })
  })
})
