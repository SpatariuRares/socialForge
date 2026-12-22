/**
 * The presenter of the explainers, if the brand pack has one ([presenter] in brand.toml), as
 * ReelForge's presenter.py reads her: one folder per outfit, one PNG per pose or expression; the
 * pose of a role, the poses a project shows (its Wardrobe), and the talking poses with their
 * mouth patches from their fit files.
 */

import { rethrownAs } from '@social-forge/assets-read'
import * as reader from '@social-forge/assets-read/presenter'
import { py, type Presenter } from '@social-forge/project'
import { repr as floatRepr } from '@social-forge/pyformat'
import { PresenterError } from './errors.ts'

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

/** A patch over a pose, a talking pose and the readers of the fit files: packages/assets-read's,
 * stopping here with PresenterError. */
export type { Patch, Talking } from '@social-forge/assets-read/presenter'
export { item, outfitOf, patch, toFloat } from '@social-forge/assets-read/presenter'

/** The talking pose `pose` of the outfit, with its mouths; null if the brand pack does not list
 * it among the talking poses of the outfit ([presenter.talking]). Stops on a fit file it cannot
 * read. */
export const talking: (presenter: Presenter, outfit: string, pose: string, cwd?: string) => reader.Talking | null = rethrownAs(PresenterError, reader.talking)

/** The width and height of a PNG, from its header; stops if it is not a PNG. */
export const pngSizeOrStop: (file: string, cwd?: string) => [number, number] = rethrownAs(PresenterError, reader.pngSizeOrStop)

/** str() of a number of a JSON file, as Python prints it. */
export function pyNumber(value: py.Py): string {
  return typeof value === 'number' ? floatRepr(value) : py.str(value)
}
