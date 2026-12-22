/**
 * The presenter of the explainers, if the brand pack has one ([presenter] in brand.toml), as
 * ReelForge's presenter.py reads her: one folder per outfit, one PNG per pose or expression; the
 * pose of a role, the poses a project shows (its Wardrobe), and the talking poses with their
 * mouth patches from their fit files.
 */

import { resolve as absolute } from 'node:path'
import { rethrownAs } from '@social-forge/assets-read'
import * as reader from '@social-forge/assets-read/presenter'
import { absolutePath, typeName } from '@social-forge/assets-read/presenter'
import { brand, py, pypath, type Presenter } from '@social-forge/project'
import { repr as floatRepr } from '@social-forge/pyformat'
import { PresenterError } from './errors.ts'
import { pngSize } from './image.ts'
import { PyError, readJson } from './pyio.ts'

// The reading part (the pose of a role, the fixed poses, the Wardrobe) is in packages/assets-read,
// so that the packages that only read the outfits need no native module; here it stops with
// PresenterError.
export { FIXED_ROLES, fixedPoses, REST, typeName, VISEMES } from '@social-forge/assets-read/presenter'
export type { Wardrobe } from '@social-forge/assets-read/presenter'

/** The files of an outfit folder that are not poses: the sheets kept to redo the cut-outs and the
 * fit files of the talking poses. The patches themselves (mouths/<pose>/, eyelids/) are copied. */
export const SHEETS = ['foglio.*', 'espressioni-*', 'mouth-sheet-*', 'mouth-fit-*', 'eyelid-sheet-*']

/** The pose of the role `role`; stops if the brand pack does not give it. */
export const pose: (presenter: Presenter, role: string) => string = rethrownAs(PresenterError, reader.pose)

/** The poses in the outfit of the post: all from the same outfit, so it stops if one is missing
 * instead of taking it from another. */
export const wardrobe: (presenter: Presenter, outfit: string, poses: string[], cwd?: string) => reader.Wardrobe = rethrownAs(PresenterError, reader.wardrobe)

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
    throw new PresenterError(`${file}: not a mouth fit file (${error.message}): cut it again with \`reelforge mouths\``)
  }
  const png = pypath.join(presenter.folder, outfit, `${pose}.png`)
  // The same stop as dress: the Scene Plan reads the pose before the reel is dressed.
  if (!pypath.exists(absolute(cwd, png))) throw new PresenterError(`outfit «${outfit}» without the poses ${pose} (${pypath.parent(png)})`)
  const [width, height] = pngSizeOrStop(png, cwd)
  return { pose, width, height, mouths }
}

/** The width and height of a PNG, from its header; stops if it is not a PNG. */
export function pngSizeOrStop(file: string, cwd: string = process.cwd()): [number, number] {
  const found = pngSize(absolute(cwd, file))
  if (found === null) throw new PresenterError(`${file}: not a PNG`)
  return found
}

/** str() of a number of a JSON file, as Python prints it. */
export function pyNumber(value: py.Py): string {
  return typeof value === 'number' ? floatRepr(value) : py.str(value)
}
