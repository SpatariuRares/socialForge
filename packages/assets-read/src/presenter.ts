/**
 * The presenter of the explainers as a reader of her outfits sees her (the reading part of
 * ReelForge's presenter.py): the pose of a role, the cover and closing poses, and the poses a
 * project shows from the outfit folder of the post (its Wardrobe), and the talking poses with their
 * mouth patches read from their fit files. Cutting the sheets and writing the fit files stay in
 * packages/presenter, which gives these again.
 */

import { readFileSync } from 'node:fs'
import { resolve as absolute } from 'node:path'
import { brand, py, pypath, type Presenter } from '@social-forge/project'
import { AssetsReadError } from './errors.ts'
import { PyError, readJson } from './pyio.ts'

/** The roles of the cover and closing poses, always those: a point cannot use them. */
export const FIXED_ROLES = ['greet', 'celebrate']
/** The visemes of the lip sync with a mouth patch, in the order of the mouth sheet after its
 * neutral head; `rest` shows the pose's own mouth. */
export const VISEMES = ['closed', 'small', 'open', 'wide', 'round', 'fv']
export const REST = 'rest'

/** The pose of the role `role`; stops if the brand pack does not give it. */
export function pose(presenter: Presenter, role: string): string {
  const found = presenter.roles.get(role)
  if (found === undefined) throw new AssetsReadError(`the brand pack gives no pose for the role «${role}» ([presenter.roles] of brand.toml)`)
  return found
}

/** The cover and closing poses. */
export function fixedPoses(presenter: Presenter): string[] {
  return FIXED_ROLES.filter((role) => presenter.roles.has(role)).map((role) => presenter.roles.get(role)!)
}

/** The presenter poses a project shows: the outfit folder they come from, as an absolute source,
 * and their names. */
export interface Wardrobe {
  folder: string
  poses: string[]
}

/** Path.absolute(): from `cwd` when relative, nothing resolved. */
export function absolutePath(path: string, cwd: string): string {
  return pypath.isAbsolute(path) ? pypath.normal(path) : pypath.join(cwd, path)
}

/** The poses in the outfit of the post: all from the same outfit, so it stops if one is missing
 * instead of taking it from another. */
export function wardrobe(presenter: Presenter, outfit: string, poses: string[], cwd: string = process.cwd()): Wardrobe {
  const source = pypath.join(presenter.folder, outfit)
  const missing = poses.filter((name) => !pypath.exists(absolute(cwd, source, `${name}.png`)))
  if (missing.length) throw new AssetsReadError(`outfit «${outfit}» without the poses ${missing.join(', ')} (${source})`)
  return { folder: absolutePath(source, cwd), poses }
}

/** type(value).__name__ */
export function typeName(value: py.Py | undefined): string {
  if (value === null || value === undefined) return 'NoneType'
  if (typeof value === 'string') return 'str'
  if (typeof value === 'bigint') return 'int'
  if (typeof value === 'number') return 'float'
  if (typeof value === 'boolean') return 'bool'
  if (py.isList(value)) return 'list'
  if (py.isDict(value)) return 'dict'
  return 'object'
}

/** A patch over a pose, a mouth or the closed eyelids: its image, as an absolute source in the
 * outfit folder, and its box on the pose PNG as it is on disk (not mirrored), in pose pixels. */
export interface Patch {
  src: string
  x: number
  y: number
  w: number
  h: number
}

/** value[key], with the KeyError and TypeError Python raises. */
export function item(value: py.Py | undefined, key: string): py.Py {
  if (py.isDict(value)) {
    if (!value.has(key)) throw new PyError(py.reprString(key))
    return value.get(key)!
  }
  if (typeof value === 'string') throw new PyError("string indices must be integers, not 'str'")
  if (py.isList(value)) throw new PyError("list indices must be integers or slices, not str")
  throw new PyError(`'${typeName(value)}' object is not subscriptable`)
}

/** float(value), with the TypeError and ValueError Python raises. */
export function toFloat(value: py.Py): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    const text = py.strip(value).replaceAll(/(?<=\d)_(?=\d)/g, '')
    if (/^[+-]?((\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)$/.test(text)) return Number(text)
    const special = text.toLowerCase().replace(/^[+-]/, '')
    if (special === 'inf' || special === 'infinity') return text.startsWith('-') ? -Infinity : Infinity
    if (special === 'nan') return NaN
    throw new PyError(`could not convert string to float: ${py.reprString(value)}`)
  }
  throw new PyError(`float() argument must be a string or a real number, not '${typeName(value)}'`)
}

/** The patch of a box of a fit file ({"file", "x", "y", "w", "h"}, the file in the `outfit`
 * folder), its image made absolute. Throws PyError (Python's KeyError, TypeError or ValueError)
 * on a malformed box. */
export function patch(box: py.Py, outfit: string, cwd: string = process.cwd()): Patch {
  const file = item(box, 'file')
  const src = absolutePath(pypath.join(outfit, py.str(file)), cwd)
  return { src, x: toFloat(item(box, 'x')), y: toFloat(item(box, 'y')), w: toFloat(item(box, 'w')), h: toFloat(item(box, 'h')) }
}

/** A talking pose: its size in pixels and its mouth patches, each [viseme, patch], from its fit
 * file. */
export interface Talking {
  pose: string
  width: number
  height: number
  mouths: Array<[string, Patch]>
}

/** The outfit of the post: its own `outfit`, otherwise the base outfit of the presenter; null
 * without either. */
export function outfitOf(post: py.PyDict, presenter: Presenter | null): string | null {
  const own = post.get('outfit')
  if (py.truthy(own)) return own as string
  return presenter ? presenter.base_outfit : null
}

/** The talking pose `pose` of the outfit, with its mouths; null if the brand pack does not list
 * it among the talking poses of the outfit ([presenter.talking]). Stops on a fit file it cannot
 * read. */
export function talking(presenter: Presenter, outfit: string, pose: string, cwd: string = process.cwd()): Talking | null {
  if (!(presenter.talking.get(outfit) ?? []).includes(pose)) return null
  const file = brand.fitFile(presenter, outfit, pose)
  let mouths: Array<[string, Patch]>
  try {
    const fit = readJson(file, cwd)
    const table = item(fit, 'mouths')
    if (!py.isDict(table)) throw new PyError(`'${typeName(table)}' object has no attribute 'items'`)
    mouths = [...table].map(([viseme, box]) => [viseme, patch(box, pypath.join(presenter.folder, outfit), cwd)])
  } catch (error) {
    if (!(error instanceof PyError)) throw error
    throw new AssetsReadError(`${file}: not a mouth fit file (${error.message}): cut it again with \`reelforge mouths\``)
  }
  const png = pypath.join(presenter.folder, outfit, `${pose}.png`)
  // The same stop as dress: the Scene Plan reads the pose before the reel is dressed.
  if (!pypath.exists(absolute(cwd, png))) throw new AssetsReadError(`outfit «${outfit}» without the poses ${pose} (${pypath.parent(png)})`)
  const [width, height] = pngSizeOrStop(png, cwd)
  return { pose, width, height, mouths }
}

/** The width and height of the PNG `path`, from its IHDR header; null if it is not a PNG. */
export function pngSize(path: string): [number, number] | null {
  const head = readFileSync(path).subarray(0, 24)
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (head.length < 24 || !head.subarray(0, 8).equals(signature) || head.subarray(12, 16).toString('latin1') !== 'IHDR') return null
  return [head.readUInt32BE(16), head.readUInt32BE(20)]
}

/** The width and height of a PNG, from its header; stops if it is not a PNG. */
export function pngSizeOrStop(file: string, cwd: string = process.cwd()): [number, number] {
  const found = pngSize(absolute(cwd, file))
  if (found === null) throw new AssetsReadError(`${file}: not a PNG`)
  return found
}
