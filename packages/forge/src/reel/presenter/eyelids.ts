/**
 * The eyelid patch of one talking pose from its eyelid sheet, for the blinks of the presenter
 * (ReelForge's eyelids.py). The eyelid sheet is a 2×1 grid of equal cells on a white background,
 * the same head at the angle of the pose and at the same size in both, only the eyes changing:
 *
 *     neutral   blink
 *
 * `eyelids` finds the window where the closed eyes differ from the neutral head, finds the
 * neutral head on the pose as `mouths` does, and writes into the outfit folder
 * `eyelids/<pose>.png` (the patch, RGBA, feathered, at the size of the pose) and
 * `eyelid-sheet-<pose>.<ext>` (the sheet), and adds the patch to the fit file of the pose
 * (mouth-fit-<pose>.json, next to its mouths, which it keeps):
 *
 *     "eyelids": {"file": "eyelids/explain.png", "sheet": "eyelid-sheet-explain.png",
 *                 "scale": 0.5, "match": 0.97, "x": 96, "y": 52, "w": 63, "h": 22}
 *
 * Derived from blink-fit.py of Talking Explainer (https://github.com/brewed-ops/talking-explainer),
 * MIT License, Copyright (c) 2026 Kenneth Villar, through ReelForge's reimplementation.
 */

import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve as absolute } from 'node:path'
import { brand, py, pypath, type Presenter } from '../../project/index.ts'
import { PresenterError } from './errors.ts'
import { writePng } from './image.ts'
import { boxEntries, fitted, previous, suffix, type Layout } from './mouths.ts'

/** The sheet kept in the outfit folder, and the patch. */
export const EYELID_SHEET = (pose: string): string => `eyelid-sheet-${pose}`
export const PATCH = (pose: string): string => `eyelids/${pose}.png`
export const LAYOUT: Layout = {
  cells: ['neutral', 'blink'],
  columns: 2,
  rows: 1,
  described: 'an eyelid sheet is a 2×1 grid of the same head on white, neutral and blink (eyes closed)',
  upper: true,
  what: 'the closed eyes',
}

/** The eyelid patch of `pose` in the outfit `outfit` from `sheet` (a path from `cwd`), into its
 * fit file; returns the line it prints, the fit file. */
export async function eyelids(presenter: Presenter, sheet: string, outfit: string, pose: string, cwd: string): Promise<string> {
  if (!presenter.poses.includes(pose)) throw new PresenterError(`the brand pack has no pose «${pose}» (presenter.poses of brand.toml)`)
  const folder = pypath.join(presenter.folder, outfit)
  const posePng = pypath.join(folder, `${pose}.png`)
  if (!pypath.isFile(absolute(cwd, posePng))) throw new PresenterError(`outfit «${outfit}» without the pose ${pose} (${folder})`)
  const [fit, patches] = await fitted(sheet, posePng, cwd, LAYOUT)
  const [{ image, box }] = patches as [(typeof patches)[number]]
  const file = PATCH(pose)
  mkdirSync(absolute(cwd, folder, 'eyelids'), { recursive: true })
  await writePng(absolute(cwd, folder, file), image)
  const kept = pypath.join(folder, `${EYELID_SHEET(pose)}${suffix(sheet)}`)
  if (pypath.resolve(sheet, cwd) !== pypath.resolve(kept, cwd)) copyFileSync(absolute(cwd, sheet), absolute(cwd, kept))
  const target = brand.fitFile(presenter, outfit, pose)
  const found = new Map<string, py.Py>([['pose', pose]])
  for (const [key, value] of previous(absolute(cwd, target))) found.set(key, value)
  found.set(
    'eyelids',
    boxEntries(
      box,
      new Map<string, py.Py>([
        ['file', file],
        ['sheet', pypath.name(kept)],
        ['scale', fit.scale],
        ['match', fit.match],
      ]),
    ),
  )
  writeFileSync(absolute(cwd, target), py.dumps(found, 2, true) + '\n')
  return target
}
