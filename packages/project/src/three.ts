/**
 * The Three.js models of the brand pack: the `[three]` table of brand.toml and its catalog, as
 * ReelForge's three/__init__.py checks them (the validation part only: staging and the runtime
 * of the models stay in ReelForge).
 *
 *     [three]                                    # optional: the 3D models of the brand pack
 *     folder = "brand/three"                     # the models and the modules they share
 *     catalog = "catalog.json"                   # optional, relative to folder: the models
 *     library = "brand/three/node_modules/three/build/three.module.min.js"  # Three.js, one file
 *     stage = "studio/lights"                    # optional: a module of `imports` whose
 *                                                # illuminate(scene) lights the scene
 *     [three.imports]                            # optional: the bare names the modules import,
 *     "studio/lights" = "lights.mjs"             # each a file of folder
 *
 * The catalog is a JSON list with one entry per model; the engine reads only `id`, `revision`,
 * `source`, `defaults`, `limits` and `values`, and keeps the others for the brand's own tools.
 */

import { general } from '@social-forge/pyformat'
import { ConfigError } from './errors.ts'
import { dumps, filled, isDict, isList, isNumber, oserror, sorted, str, within, type Py, type PyDict } from './py.ts'
import { isDir, isFile, join, parent, readText, relativeTo, resolve } from './pypath.ts'
import { JSONDecodeError, loads } from './pyjson.ts'

// `^[a-z][a-z0-9-]*$` with Python's `$`, which also matches before a final newline.
const ID = /^[a-z][a-z0-9-]*\n?$/

/** The [three] table or the catalog of the brand pack does not hold. */
export class ThreeError extends ConfigError {}

export interface Model {
  id: string
  revision: bigint | number | string
  /** The module, relative to the folder of the models. */
  source: string
  defaults: PyDict
  limits: Map<string, [bigint | number, bigint | number]>
  values: Map<string, Py[]>
}

export interface Three {
  folder: string
  catalog: string
  library: string
  imports: Map<string, string>
  stage: string | null
  models: Map<string, Model>
}

/** Every control of the model, flattened (`face.pupil`), in a stable order. */
export function controls(model: Model): string[] {
  const known = new Set([...flat(model.defaults).keys(), ...model.limits.keys(), ...model.values.keys()])
  return [...known]
}

/** The controls with one nesting level flattened: {"face": {"pupil": 80}} → face.pupil. */
export function flat(values: PyDict, prefix = ''): PyDict {
  const found: PyDict = new Map()
  for (const [key, value] of values) {
    if (isDict(value) && !prefix) for (const [inner, item] of flat(value, `${key}.`)) found.set(inner, item)
    else found.set(prefix + key, value)
  }
  return found
}

/** The [three] table of brand.toml `file`, with paths relative to the project root; null
 * without one. */
export function load(file: string, data: Py | undefined, root: string): Three | null {
  if (data === undefined) return null
  if (!isDict(data)) throw new ThreeError(`${file}: three is a table with folder and library`)
  const table = data

  const path = (key: string, base: string): string => {
    const value = table.get(key)
    if (!filled(value)) {
      throw new ThreeError(`${file}: three.${key} is missing, a path`)
    }
    const found = join(base, value)
    if (!isFile(found) && key !== 'folder') throw new ThreeError(`${file}: three.${key}: ${found} does not exist`)
    return found
  }

  const keys = ['folder', 'catalog', 'library', 'imports', 'stage']
  const extra = sorted([...table.keys()].filter((key) => !keys.includes(key)))
  if (extra.length) {
    throw new ThreeError(`${file}: three has no ${extra.join(', ')}; its keys are folder, catalog, library, imports and stage`)
  }
  const folder = path('folder', root)
  if (!isDir(folder)) throw new ThreeError(`${file}: three.folder: ${folder} is not a folder`)
  const library = path('library', root)
  const named = table.get('catalog')
  const catalog = join(folder, typeof named === 'string' && named !== '' ? named : 'catalog.json')
  if (!isFile(catalog)) throw new ThreeError(`${file}: the catalog of the models ${catalog} does not exist`)
  const imports = table.has('imports') ? table.get('imports') : new Map()
  if (!isDict(imports) || ![...imports.values()].every((value) => typeof value === 'string')) {
    throw new ThreeError(`${file}: three.imports maps names to files, e.g. "studio/x" = "x.mjs"`)
  }
  for (const [name, value] of imports) {
    if (name === 'three' || name.startsWith('reelforge/')) throw new ThreeError(`${file}: three.imports: «${name}» is a name of the engine`)
    inside(file, folder, join(folder, value as string), `three.imports «${name}»`)
  }
  const stage = table.get('stage') ?? null
  if (stage !== null && !(typeof stage === 'string' && imports.has(stage))) {
    throw new ThreeError(`${file}: three.stage «${str(stage)}» is not a name of three.imports`)
  }
  return {
    folder,
    catalog,
    library,
    imports: new Map(imports as Map<string, string>),
    stage: stage as string | null,
    models: models(catalog, folder),
  }
}

/** Stops unless `found` is a file inside the folder of the models, which staging copies. */
function inside(file: string, folder: string, found: string, what: string): void {
  if (!isFile(found)) throw new ThreeError(`${file}: ${what}: ${found} does not exist`)
  if (relativeTo(resolve(found, '/'), resolve(folder, '/')) === null) {
    throw new ThreeError(`${file}: ${what}: ${found} is outside three.folder ${folder}`)
  }
}

/** The models of the catalog, by id, each entry checked. */
export function models(catalog: string, folder: string): Map<string, Model> {
  let entries: Py
  try {
    entries = loads(readText(catalog))
  } catch (error) {
    if (error instanceof JSONDecodeError) throw new ThreeError(`${catalog}: not valid JSON (${error.message})`)
    if ((error as NodeJS.ErrnoException).code) throw new ThreeError(`${catalog}: not valid JSON (${oserror(error, catalog)})`)
    throw error
  }
  if (!isList(entries)) throw new ThreeError(`${catalog}: a list of models, one object each`)
  const found = new Map<string, Model>()
  entries.forEach((entry, index) => {
    const model = modelOf(catalog, folder, index + 1, entry)
    if (found.has(model.id)) throw new ThreeError(`${catalog}: model «${model.id}» twice`)
    found.set(model.id, model)
  })
  return found
}

function modelOf(catalog: string, folder: string, n: number, entry: Py): Model {
  let where = `${catalog}: model ${n}`
  if (!isDict(entry)) throw new ThreeError(`${where}: an object with id, revision, source and defaults`)
  const id = entry.get('id')
  if (typeof id !== 'string' || !ID.test(id)) throw new ThreeError(`${where}: id is lower case letters, digits and dashes, e.g. robot`)
  where = `${catalog}: model «${id}»`
  const revision = entry.get('revision')
  if (!(typeof revision === 'bigint' || typeof revision === 'string') || revision === '') {
    throw new ThreeError(`${where}: revision is missing, a number or a string`)
  }
  const source = entry.get('source')
  if (typeof source !== 'string' || !(source.endsWith('.mjs') || source.endsWith('.js'))) {
    throw new ThreeError(`${where}: source is the model's module, a .mjs file`)
  }
  inside(catalog, folder, join(parent(catalog), source), `model «${id}» source`)
  const defaults = entry.get('defaults')
  if (!isDict(defaults)) throw new ThreeError(`${where}: defaults is an object with the initial controls`)
  const limits = entry.has('limits') ? entry.get('limits') : new Map()
  if (
    !isDict(limits) ||
    ![...limits.values()].every(
      (pair) => isList(pair) && pair.length === 2 && pair.every(finite) && (pair[0] as bigint | number) < (pair[1] as bigint | number),
    )
  ) {
    throw new ThreeError(`${where}: limits maps each number control to [min, max], min < max`)
  }
  const values = entry.has('values') ? entry.get('values') : new Map()
  if (!isDict(values) || ![...values.values()].every((choices) => isList(choices) && choices.length > 0)) {
    throw new ThreeError(`${where}: values maps each control to the list of its values`)
  }
  const module = relativeTo(resolve(join(parent(catalog), source), '/'), resolve(folder, '/'))!
  const model: Model = {
    id,
    revision,
    source: module,
    defaults,
    limits: new Map([...limits].map(([key, pair]) => [key, [(pair as Py[])[0], (pair as Py[])[1]] as [bigint | number, bigint | number]])),
    values: new Map([...values].map(([key, choices]) => [key, [...(choices as Py[])]])),
  }
  const wrong = controlProblems(model, defaults, 'defaults')
  if (wrong.length) throw new ThreeError(`${where}: ${wrong.join('; ')}`)
  return model
}

function finite(value: Py): boolean {
  return isNumber(value) && (typeof value === 'bigint' || Number.isFinite(value))
}

function kindOf(value: Py | undefined): string {
  if (typeof value === 'boolean') return 'true or false'
  if (isNumber(value) && finite(value)) return 'a number'
  if (typeof value === 'string') return 'a string'
  return 'a list or an object'
}

/** f"{value:g}" of a number. */
const g = (value: bigint | number): string => general(Number(value))

/** What is wrong with `values` for `model`: an unknown control, a number outside its limits, a
 * value outside its list, a value of another kind than its default. Each message names the
 * control after `where`. */
export function controlProblems(model: Model, values: Py | undefined, where: string): string[] {
  if (!isDict(values)) return [`${where}: an object of controls`]
  const defaults = flat(model.defaults)
  const known = controls(model)
  const found: string[] = []
  for (const [name, value] of flat(values)) {
    const field = `${where}.${name}`
    if (!known.includes(name)) {
      found.push(`${field}: «${model.id}» has no control ${name}, they are ${known.join(', ')}`)
      continue
    }
    const choices = model.values.get(name)
    if (choices) {
      if (!within(value, choices)) found.push(`${field}: «${str(value)}» is not one of ${choices.map(str).join(', ')}`)
      continue
    }
    const limits = model.limits.get(name)
    if (limits) {
      const [low, high] = limits
      if (!(isNumber(value) && finite(value))) found.push(`${field}: ${dumps(value, undefined, true)} is not a number`)
      else if (!(low <= value && value <= high)) found.push(`${field}: ${g(value)} is outside ${g(low)}..${g(high)}`)
      continue
    }
    if (defaults.has(name) && kindOf(value) !== kindOf(defaults.get(name))) {
      found.push(`${field}: ${dumps(value, undefined, true)} is not ${kindOf(defaults.get(name))}`)
    }
  }
  return found
}
