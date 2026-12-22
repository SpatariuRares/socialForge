/**
 * The boundary between the areas: the areas every format shares (everything in src/ but reel/,
 * carousel/ and cli/) never import from reel/ or carousel/. Each import of each source file is
 * read (static, dynamic, `export … from`, `import.meta.resolve`) and its relative path resolved.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))
/** The areas of one format, and the command line that runs them all. */
const FORMAT_AREAS = ['reel', 'carousel']
const MAY_IMPORT_THEM = [...FORMAT_AREAS, 'cli']

const SPECIFIERS = [
  /\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /^\s*import\s*['"]([^'"]+)['"]/gm,
  /\bimport\.meta\.resolve\(\s*['"]([^'"]+)['"]\s*\)/g,
]

/** The module specifiers `text` imports. */
function importsOf(text: string): string[] {
  return SPECIFIERS.flatMap((pattern) => [...text.matchAll(pattern)].map((found) => found[1]!))
}

/** The area of a path under src/ (its first folder), or null outside src/. */
const areaOf = (path: string): string | null => {
  const inner = relative(SRC, path)
  return inner.startsWith('..') || !inner.includes(sep) ? null : inner.split(sep)[0]!
}

/** Every `file -> target` where a shared area imports from reel/ or carousel/. */
function violations(files: ReadonlyMap<string, string>): string[] {
  const found: string[] = []
  for (const [file, text] of files) {
    const area = areaOf(file)
    if (area === null || MAY_IMPORT_THEM.includes(area)) continue
    for (const specifier of importsOf(text)) {
      if (!specifier.startsWith('.')) continue
      const target = resolve(dirname(file), specifier)
      const into = areaOf(target)
      if (into !== null && FORMAT_AREAS.includes(into)) found.push(`${relative(SRC, file)} -> ${relative(SRC, target)}`)
    }
  }
  return found
}

function sources(folder: string): Map<string, string> {
  const files = new Map<string, string>()
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) for (const [file, text] of sources(path)) files.set(file, text)
    else if (/\.(ts|mts|js|mjs)$/.test(entry.name)) files.set(path, readFileSync(path, 'utf8'))
  }
  return files
}

describe('the shared areas', () => {
  it('never import from reel/ or carousel/', () => {
    const files = sources(SRC)
    expect(files.size).toBeGreaterThan(100)
    expect(violations(files)).toEqual([])
  })

  it('are caught when one does', () => {
    const files = new Map([
      [join(SRC, 'content', 'x.ts'), "import { a } from '../reel/presenter/index.ts'\nexport { b } from '../carousel/cli.ts'\nconst c = await import('../reel/visemes.ts')"],
      [join(SRC, 'images', 'y.ts'), "import '../reel/adapters.ts'\nimport { d } from './context.ts'"],
      [join(SRC, 'reel', 'z.ts'), "import { e } from '../carousel/cli.ts'"],
      [join(SRC, 'cli', 'w.ts'), "import { f } from '../reel/index.ts'"],
    ])
    expect(violations(files)).toEqual([
      join('content', 'x.ts') + ' -> ' + join('reel', 'presenter', 'index.ts'),
      join('content', 'x.ts') + ' -> ' + join('carousel', 'cli.ts'),
      join('content', 'x.ts') + ' -> ' + join('reel', 'visemes.ts'),
      join('images', 'y.ts') + ' -> ' + join('reel', 'adapters.ts'),
    ])
  })
})
