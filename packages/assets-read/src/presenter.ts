/**
 * The presenter of the explainers as a reader of her outfits sees her (the reading part of
 * ReelForge's presenter.py): the pose of a role, the cover and closing poses, and the poses a
 * project shows from the outfit folder of the post (its Wardrobe). Cutting the sheets, the talking
 * poses and their fit files stay in packages/presenter, which gives these again.
 */

import { resolve as absolute } from 'node:path'
import { py, pypath, type Presenter } from '@social-forge/project'
import { AssetsReadError } from './errors.ts'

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
