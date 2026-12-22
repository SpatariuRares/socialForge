/**
 * The reference of the Renderer projects of the examples (ReelForge's reference.py): one example
 * post per model (the engine one in this package's examples/, the brand pack ones in
 * `[models].examples`), with all the blocks, prepared in its formats by the Renderer, and a
 * versioned copy in the `folders.reference` folder of reelforge.toml to compare them with. Text
 * files are kept whole, the others as a line of binari.txt with their size and SHA-256. The
 * projects are the Renderer's: compose hands each example to `Renderer.prepare`, with stand-in
 * fonts and no music, and reads back what it wrote.
 */

import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { allModels, type Model, type Scope } from '@social-forge/models'
import { ConfigError, py, pypath, type Brand, type Config } from '@social-forge/project'
import { unifiedDiff } from '@social-forge/reader-test'
import { requiredFormats, type Renderer } from './renderer.ts'

/** Text files are versioned whole; the others (images, sounds, fonts) only as a line of this
 * list, with size and SHA-256. */
export const TEXT = new Set(['.html', '.css', '.js', '.json', '.svg', '.md', '.txt'])
export const BINARIES = 'binari.txt'
/** The stand-in for the brand pack fonts; its text stays this one, because the saved references
 * carry its fingerprint. */
export const FONT_STAND_IN = Buffer.from('segnaposto: il font vero viene da frontend/node_modules\n')
/** The example posts of the engine models (ReelForge's reelforge/examples/), byte for byte. */
export const ENGINE_EXAMPLES = pypath.normal(fileURLToPath(new URL('../examples', import.meta.url)))

/** The reference folder of the project, `folders.reference` of reelforge.toml; ConfigError if
 * the project declares none. */
export function folder(config: Config): string {
  if (config.reference === null) {
    throw new ConfigError('folders.reference is missing in reelforge.toml: the folder of the reference of the example projects')
  }
  return config.reference
}

/** The folder with the example post of `model`, in <folder>/<model>/: the brand pack's
 * (`[models].examples`) if it has one, otherwise the engine's. */
export function examplesOf(model: Model, scope: Scope): string {
  const examples = scope.brand.examples
  if (examples && pypath.isDir(pypath.join(examples, model.name))) return examples
  return ENGINE_EXAMPLES
}

/** The files under `root`, by relative POSIX name, in Python's order of sorted paths. */
function filesUnder(root: string): string[] {
  const found: string[][] = []
  const walk = (at: string, parts: string[]): void => {
    for (const name of readdirSync(at)) {
      const path = join(at, name)
      const stat = statSync(path)
      if (stat.isDirectory()) walk(path, [...parts, name])
      else if (stat.isFile()) found.push([...parts, name])
    }
  }
  if (pypath.isDir(root)) walk(root, [])
  found.sort((a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1
    return a.length - b.length
  })
  return found.map((parts) => parts.join('/'))
}

const suffix = (name: string): string => {
  const last = name.slice(name.lastIndexOf('/') + 1)
  const dot = last.lastIndexOf('.')
  return dot > 0 ? last.slice(dot) : ''
}

/** The files of the projects as text, by relative name: text files whole, the others as lines of
 * binari.txt. */
export function snapshot(projects: string): Map<string, string> {
  const texts = new Map<string, string>()
  const binaries: string[] = []
  for (const name of filesUnder(projects)) {
    const data = readFileSync(join(projects, name))
    if (TEXT.has(suffix(name))) texts.set(name, data.toString('utf8'))
    else binaries.push(`${name}  ${data.length}  ${createHash('sha256').update(data).digest('hex')}\n`)
  }
  texts.set(BINARIES, binaries.join(''))
  return texts
}

/** The saved reference, by relative name; empty if there is none. */
export function stored(target: string): Map<string, string> {
  return new Map(filesUnder(target).map((name) => [name, readFileSync(join(target, name), 'utf8')]))
}

/** The brand pack with stand-in fonts of the same names in `folder`, written there. */
export function standIns(pack: Brand, folder: string): Brand {
  mkdirSync(folder, { recursive: true })
  const fonts = pack.fonts.map((font) => ({ ...font, file: pypath.join(folder, pypath.name(font.file)) }))
  for (const font of fonts) writeFileSync(font.file, FONT_STAND_IN)
  return { ...pack, fonts }
}

/** The projects of the example posts in the configured formats, like `sync`, but with stand-in
 * fonts and without the music; the folder of the projects. */
export async function generate(out: string, scope: Scope, renderer: Renderer): Promise<string> {
  const brand = standIns(scope.brand, pypath.join(out, '.font'))
  const projects = pypath.join(out, 'projects')
  for (const model of allModels(scope)) {
    const examples = examplesOf(model, scope)
    await renderer.prepare(model.name, examples, projects, requiredFormats(model.name, examples, scope), { brand, music: false, quiet: true })
  }
  return projects
}

async function inScratch<T>(run: (scratch: string) => Promise<T>): Promise<T> {
  const scratch = mkdtempSync(join(tmpdir(), 'compose-reference-'))
  try {
    return await run(scratch)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/** str.splitlines(keepends=True) */
export function splitLines(text: string): string[] {
  return text.match(/[^\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]*(?:\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]|$)/g)!.filter((line) => line !== '')
}

/** difflib.unified_diff(a, b, fromfile, tofile) of lines with their ends, joined. */
function diffed(before: string, now: string, fromfile: string, tofile: string): string {
  return unifiedDiff(splitLines(before), splitLines(now), fromfile, tofile)
    .map((line, index) => (index < 2 || line.startsWith('@@ ') ? line + '\n' : line))
    .join('')
}

/** What changes between the preview projects regenerated now and the reference in `target`: a
 * unified diff per text file, one line per file missing or extra. Empty if they are the same.
 * Without `target`, the project's reference. */
export async function differences(scope: Scope, renderer: Renderer, target: string | null = null): Promise<string[]> {
  const now = await inScratch(async (scratch) => snapshot(await generate(scratch, scope, renderer)))
  const before = stored(target ?? folder(scope.config))
  const found: string[] = []
  for (const name of py.sorted(new Set([...before.keys(), ...now.keys()]))) {
    if (!now.has(name)) found.push(`${name}: in the reference, not in the projects`)
    else if (!before.has(name)) found.push(`${name}: in the projects, not in the reference`)
    else if (before.get(name) !== now.get(name)) found.push(diffed(before.get(name)!, now.get(name)!, `reference/${name}`, `projects/${name}`))
  }
  return found
}

/** Rewrites the reference in `target` (without, the project's) from the example projects of now,
 * and returns it. */
export async function write(scope: Scope, renderer: Renderer, target: string | null = null): Promise<string> {
  const into = target ?? folder(scope.config)
  const files = await inScratch(async (scratch) => snapshot(await generate(scratch, scope, renderer)))
  rmSync(into, { recursive: true, force: true })
  for (const [name, text] of files) {
    const path = pypath.join(into, name)
    mkdirSync(pypath.parent(path), { recursive: true })
    writeFileSync(path, text)
  }
  return into
}

