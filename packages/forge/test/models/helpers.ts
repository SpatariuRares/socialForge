// What the tests share: the golden files, read with pyjson (Python's 7 and 7.0 apart), projects
// written into temporary folders, the TypeScript brand pack of the engine's test project laid
// over the Python one, and the outcome of a call as the golden files keep it.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll } from 'vitest'
import { py, pyjson } from '../../src/project/index.ts'
import { ModelsError } from '../../src/models/errors.ts'
import { PyException, type Py } from '../../src/models/py.ts'

export const GOLDEN = fileURLToPath(new URL('../../../../contracts/models/golden/', import.meta.url))
export const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url))
export const BLOCKS = fileURLToPath(new URL('../../blocks', import.meta.url))

export type FileContent = string | { base64: string }

/** A golden file, its values as Python read them (Maps, bigints and floats). */
export function golden(name: string): py.PyDict | Py[] {
  return pyjson.loads(readFileSync(join(GOLDEN, name), 'utf8')) as py.PyDict
}

let top: string | null = null
let count = 0

function scratch(): string {
  if (top === null) {
    top = realpathSync(mkdtempSync(join(tmpdir(), 'models-test-')))
    afterAll(() => rmSync(top!, { recursive: true, force: true }))
  }
  return top
}

function bytes(content: Py): Buffer {
  if (typeof content === 'string') return Buffer.from(content, 'utf8')
  if (content instanceof Map) return Buffer.from(content.get('base64') as string, 'base64')
  return Buffer.from(String(content))
}

/** A new temporary root with `files` (path → text or {base64}). */
export function materialize(...groups: (py.PyDict | Record<string, string> | null | undefined)[]): string {
  const root = join(scratch(), `case-${++count}`)
  mkdirSync(root, { recursive: true })
  for (const files of groups) {
    if (!files) continue
    const entries = files instanceof Map ? [...files] : Object.entries(files)
    for (const [name, content] of entries) {
      mkdirSync(dirname(join(root, name)), { recursive: true })
      writeFileSync(join(root, name), bytes(content as Py))
    }
  }
  return root
}

/** The TypeScript twin of the engine's test brand pack (scheda and closing), laid over a project
 * that has the Python one. */
export function overlay(root: string): void {
  if (!statSafe(join(root, 'brand/models/scheda.py'))) return
  cpSync(join(FIXTURES, 'engine/brand'), join(root, 'brand'), { recursive: true })
}

/** A fixture brand pack of the tests (test/fixtures/<name>) copied into a new root. */
export function fixture(name: string): string {
  const root = join(scratch(), `case-${++count}`)
  cpSync(join(FIXTURES, name), root, { recursive: true })
  return root
}

function statSafe(path: string): boolean {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}

/** The files under `folder`, by relative path. */
export function listing(folder: string, prefix = ''): string[] {
  const found: string[] = []
  for (const entry of readdirSync(join(folder, prefix))) {
    const name = prefix ? `${prefix}/${entry}` : entry
    if (statSync(join(folder, name)).isDirectory()) found.push(...listing(folder, name))
    else found.push(name)
  }
  return found
}

/** A value with every string's `root` written <ROOT>. */
export function shown(value: unknown, root: string): py.Json {
  if (typeof value === 'string') return value.replaceAll(root, '<ROOT>')
  if (Array.isArray(value)) return value.map((item) => shown(item, root))
  if (value instanceof Map) return new Map([...value].map(([key, item]) => [key, shown(item, root)])) as py.PyDict
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shown(item, root)]))
  return value as py.Json
}

/** The type name of an error as the golden files keep it (Python's class). */
export function errorType(error: unknown): string | null {
  if (error instanceof ModelsError) return 'SystemExit'
  if (error instanceof PyException) return error.type
  if (error instanceof Error && ['JSONDecodeError', 'BrandError'].includes(error.name)) return error.name
  if (error instanceof Error && error.constructor.name === 'BrandError') return 'BrandError'
  return null
}

/** {"value": …} or {"error": {"type", "message"}}, as generate.py's outcome(). */
export function outcome(work: () => unknown, root: string): py.Json {
  try {
    return { value: shown(work(), root) }
  } catch (error) {
    const type = errorType(error)
    if (type === null) throw error
    return { error: { type, message: shown((error as Error).message, root) } }
  }
}

/** The same, for work that waits. */
export async function settled(work: () => Promise<unknown>, root: string): Promise<py.Json> {
  try {
    return { value: shown(await work(), root) }
  } catch (error) {
    const type = errorType(error)
    if (type === null) throw error
    return { error: { type, message: shown((error as Error).message, root) } }
  }
}

/** json.dumps(value, ensure_ascii=False, indent=1): the form two values are compared in. */
export const dumps = (value: py.Json): string => py.dumps(value, 1)

export const get = (value: Py | undefined, key: string): Py => (value as py.PyDict).get(key)!
