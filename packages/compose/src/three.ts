/**
 * The Three.js models of the brand pack as compose stages them (ReelForge's three/__init__.py,
 * whose table and catalog packages/project reads): the files of the folder of the models that go
 * into a render, and those whose change must render the posts again; the controls of
 * `three preview` and the text of `three check`. The engine runtime that draws the models in the
 * page (three/runtime.mjs) is the render's: the HyperFrames staging copies it, not compose.
 */

import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { PyException, type Py, type PyDict } from '@social-forge/models'
import { py, pyjson, pypath, three } from '@social-forge/project'
import { ComposeError } from './errors.ts'

/** What staging leaves out of the folder of the models: installed packages and tool caches. */
export const SKIPPED = ['node_modules', '__pycache__', '.*']

const skipped = (part: string): boolean => part === 'node_modules' || part === '__pycache__' || part.startsWith('.')

/** The files of the folder of the models that go into a render, in a stable order (sorted as
 * Python sorts paths). */
export function stagedFiles(folder: string): string[] {
  const found: string[][] = []
  const walk = (at: string, parts: string[]): void => {
    let names: string[]
    try {
      names = readdirSync(at)
    } catch {
      return
    }
    for (const name of names) {
      const path = join(at, name)
      const inner = [...parts, name]
      let stat
      try {
        stat = statSync(path)
      } catch {
        continue
      }
      if (stat.isDirectory()) walk(path, inner)
      else if (stat.isFile() && !inner.some(skipped)) found.push(inner)
    }
  }
  walk(folder, [])
  found.sort(comparedParts)
  return found.map((parts) => pypath.join(folder, ...parts))
}

/** Path ordering: part by part, by code point. */
function comparedParts(a: string[], b: string[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return py.sorted([a[i]!, b[i]!])[0] === a[i] ? -1 : 1
  }
  return a.length - b.length
}

/** The files whose change must render the posts again: the library and every file of the folder
 * that staging copies (Three.files). */
export function files(models: three.Three): string[] {
  return [models.library, ...stagedFiles(models.folder)]
}

/** The controls of `three preview`, `name=value` each: a JSON value (a number, true, false) or
 * else a string; `face.pupil=80` nests. */
export function controls(pairs: readonly string[]): PyDict {
  const found: PyDict = new Map()
  for (const pair of pairs) {
    const at = pair.indexOf('=')
    const name = at < 0 ? pair : pair.slice(0, at)
    if (at < 0 || !name) throw new ComposeError(`«${pair}»: a control is name=value, e.g. gaze=15`)
    const raw = pair.slice(at + 1)
    let value: Py
    try {
      value = pyjson.loads(raw)
    } catch (error) {
      if (!(error instanceof pyjson.JSONDecodeError)) throw error
      value = raw
    }
    const dot = name.indexOf('.')
    if (dot >= 0) {
      const head = name.slice(0, dot)
      if (!found.has(head)) found.set(head, new Map())
      const inner = found.get(head)
      if (!py.isDict(inner)) throw new PyException('TypeError', `'${typeof inner}' object does not support item assignment`)
      inner.set(name.slice(dot + 1), value)
    } else {
      found.set(name, value)
    }
  }
  return found
}

/** The text of `three check`: the catalog and each model with its revision, its module and its
 * controls. */
export function checkText(models: three.Three): string {
  const lines = [`${models.catalog}: ${models.models.size} models`]
  for (const model of models.models.values()) {
    const names = three.controls(model).join(', ') || 'no controls'
    lines.push(`  ${model.id} (revision ${py.str(model.revision)}, ${model.source}): ${names}`)
  }
  return lines.join('\n')
}
