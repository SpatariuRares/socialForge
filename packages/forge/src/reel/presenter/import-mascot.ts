/**
 * An outfit of the presenter from a Talking Explainer mascot folder, without drawing or cutting
 * any sheet (ReelForge's import_mascot.py). The mascot folder, as Talking Explainer writes it:
 *
 *     poses/<pose>.png              # one PNG per pose
 *     poses/<pose>-blink.png        # optional: the same pose with the eyes closed
 *     mouths/<pose>/<viseme>.png    # the six mouth patches of a talking pose
 *     mouth-fit.json                # {pose: {x, y, w, h, score}}: the mouth window on the pose
 *     blink-fit.json                # {pose: {x, y, scale, score, blink}}: the head on the pose
 *
 * `importMascot` writes into the outfit folder every pose PNG as it is, and for each talking pose
 * its six mouth patches, its eyelid patch (where the blink frame differs from the pose inside the
 * head of blink-fit.json, feathered and clamped to the pose as `eyelids` does) and its fit file
 * `mouth-fit-<pose>.json`. A pose without mouths, without a blink frame, or with a fit score under
 * the floor of `mouths` is imported plain and reported. It also brings over the faces (as
 * expressions), the effect stickers (`fx/` beside the presenter folder), the sources of the cut
 * (`<outfit>-source/`) and the Talking Explainer license with each. It is built in a staging
 * folder inside the presenter folder and moved into place only when all of it is there: a stop
 * writes nothing. With `force` the new outfit folder and `<outfit>-source/` replace the earlier
 * ones.
 *
 * Derived from mouth-fit.py and blink-fit.py of Talking Explainer
 * (https://github.com/brewed-ops/talking-explainer), MIT License, Copyright (c) 2026 Kenneth
 * Villar: it reads their output.
 */

import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve as absolute } from 'node:path'
import { brand, py, pypath, type Presenter } from '../../project/index.ts'
import { PresenterError } from './errors.ts'
import { LAYOUT, PATCH } from './eyelids.ts'
import { read, size, writePng } from './image.ts'
import { BELOW, CHANGE, MATCH, boxEntries, clamped, crop, feather, plane, window, type Box, type Plane } from './mouths.ts'
import { VISEMES, pyNumber } from './presenter.ts'
import { PyError, readJson } from './pyio.ts'
import { pyround } from './numpy.ts'

/** The blink frame of a pose: poses/<pose>-blink.png. */
export const BLINK_SUFFIX = '-blink'
export const MOUTH_FIT = 'mouth-fit.json'
export const BLINK_FIT = 'blink-fit.json'
/** The faces of the mascot, whose size times the `scale` of blink-fit.json is the head on a pose. */
export const FACES = ['faces/blink.png', 'faces/neutral.png']
/** The effect stickers: fx/ of the mascot, fx/ beside the presenter folder. */
export const FX = 'fx'
/** The sources of the cut, kept beside the outfit folder, and the notice kept with them. */
export const SOURCES = (outfit: string): string => `${outfit}-source`
export const NOTICE_FILE = 'LICENSE-talking-explainer.txt'
/** The full Talking Explainer license, with its exceptions (the demo artwork is not MIT),
 * shipped with the package (licenses/talking-explainer.txt, a copy of ReelForge's). */
export const NOTICE = fileURLToPath(new URL('../../../licenses/talking-explainer.txt', import.meta.url))
/** The mouth faces (`faces/mouth-<viseme>.png`), left out of the expressions. */
export const MOUTH_FACE = 'mouth-'

/** A pose of the mascot, and why it stays plain (null when it talks). */
export interface Pose {
  name: string
  plainReason: string | null
}

type Table = Map<string, py.PyDict>

/** The names in `folder` matching `*<ending>` (pathlib's glob: hidden names too), or none. */
function glob(folder: string, ending: string): string[] {
  try {
    return readdirSync(folder).filter((name) => name.endsWith(ending) && name.length >= ending.length)
  } catch {
    return []
  }
}

const stem = (name: string): string => (name.lastIndexOf('.') > 0 ? name.slice(0, name.lastIndexOf('.')) : name)
const isDirectory = (path: string): boolean => pypath.isDir(path)

/** `import-mascot <folder> <outfit> [--force]`; returns the lines it prints. */
export async function importMascot(presenter: Presenter, folder: string, outfit: string, force: boolean, cwd: string): Promise<string> {
  const at = (path: string): string => absolute(cwd, path)
  const target = pypath.join(presenter.folder, outfit)
  const keptSources = pypath.join(presenter.folder, SOURCES(outfit))
  const fx = pypath.join(pypath.parent(presenter.folder), FX)
  if (existsSync(at(target)) && !force) throw new PresenterError(`outfit «${outfit}» already exists (${target}): add --force to import over it`)
  const [poses, mouthFit, blinkFit] = readMascot(folder, cwd)
  // The folders the staging needs that are not there yet, innermost first.
  const created = [presenter.folder, ...pypath.parents(presenter.folder)].filter((path) => !existsSync(at(path)))
  mkdirSync(at(presenter.folder), { recursive: true })
  let faces: string[] | null = null
  let stickersFound: string[] | null = null
  try {
    const staging = mkdtempSync(at(pypath.join(presenter.folder, `.${outfit}-import-`)))
    try {
      const built = pypath.join(staging, 'outfit')
      const builtSources = pypath.join(staging, 'source')
      const builtFx = pypath.join(staging, FX)
      mkdirSync(built)
      for (const pose of poses) {
        copyFileSync(at(pypath.join(folder, 'poses', `${pose.name}.png`)), pypath.join(built, `${pose.name}.png`))
        if (pose.plainReason) continue
        const fit = await talking(folder, built, pose.name, mouthFit.get(pose.name)!, blinkFit.get(pose.name)!, `../${pypath.name(keptSources)}`, cwd)
        writeFileSync(pypath.join(built, pypath.name(brand.fitFile(presenter, outfit, pose.name))), py.dumps(fit, 2, true) + '\n')
      }
      faces = expressions(at(folder), built)
      notice(built)
      sources(at(folder), builtSources)
      stickersFound = stickers(at(folder), builtFx)
      // All built: into place, the earlier outfit and sources (with --force) swapped out.
      replace(built, at(target), pypath.join(staging, 'earlier-outfit'))
      replace(builtSources, at(keptSources), pypath.join(staging, 'earlier-source'))
      // fx/ is shared by the outfits: added to, not replaced.
      if (stickersFound !== null) cpSync(builtFx, at(fx), { recursive: true })
    } finally {
      rmSync(staging, { recursive: true, force: true })
    }
  } catch (error) {
    // The folders made for the staging, left empty.
    for (const path of created) {
      try {
        rmdirSync(at(path))
      } catch {
        // not empty, or gone
      }
    }
    throw error
  }
  const keptLines = [stickersFound !== null ? `fx: ${stickersFound.join(', ')} in ${fx}` : `fx: none (the mascot has no ${FX}/)`, `sources: ${keptSources}`]
  return `${target}\n${summary(poses, outfit, faces, keptLines)}`
}

/** `built` moved to `target`, an earlier `target` first moved aside to `earlier`. */
function replace(built: string, target: string, earlier: string): void {
  if (existsSync(target)) renameSync(target, earlier)
  renameSync(built, target)
}

/** The faces of the mascot copied into the outfit folder as its expressions, one PNG each under
 * its name, without the mouth faces; their names (null without faces/). */
function expressions(folder: string, target: string): string[] | null {
  const faces = pypath.join(folder, 'faces')
  if (!isDirectory(faces)) return null
  const names = py.sorted(glob(faces, '.png').map(stem).filter((name) => !name.startsWith(MOUTH_FACE)))
  for (const name of names) copyFileSync(pypath.join(faces, `${name}.png`), pypath.join(target, `${name}.png`))
  return names
}

/** The effect stickers of the mascot copied into `target`, with the Talking Explainer license;
 * their names (null without fx/). */
function stickers(folder: string, target: string): string[] | null {
  if (!isDirectory(pypath.join(folder, FX))) return null
  const names = py.sorted(glob(pypath.join(folder, FX), '.png').map(stem))
  mkdirSync(target, { recursive: true })
  for (const name of names) copyFileSync(pypath.join(folder, FX, `${name}.png`), pypath.join(target, `${name}.png`))
  notice(target)
  return names
}

/** The sources of the cut copied into `target` under the names the fit files give (the original
 * sheets, manifest.json, the fit files, the review images and the blink frames), with the Talking
 * Explainer license. */
function sources(folder: string, target: string): void {
  mkdirSync(pypath.join(target, 'poses'), { recursive: true })
  const files = [...readdirSync(folder), ...glob(pypath.join(folder, 'poses'), `${BLINK_SUFFIX}.png`).map((name) => `poses/${name}`)]
  for (const file of files) if (pypath.isFile(pypath.join(folder, file))) copyFileSync(pypath.join(folder, file), pypath.join(target, file))
  notice(target)
}

/** The Talking Explainer license written into `target`, beside what came from the mascot. */
function notice(target: string): void {
  copyFileSync(NOTICE, pypath.join(target, NOTICE_FILE))
}

/** The poses of the mascot, each talking or plain with the reason, and its mouth-fit.json and
 * blink-fit.json; stops on a missing pose PNG, mouth patch or fit entry. */
export function readMascot(folder: string, cwd: string): [Pose[], Table, Table] {
  const at = (path: string): string => absolute(cwd, path)
  const shown = pypath.normal(folder)
  if (!isDirectory(at(pypath.join(folder, 'poses')))) throw new PresenterError(`${shown}: not a Talking Explainer mascot (no poses/ folder)`)
  const [mouthFit, blinkFit] = fits(folder, cwd)
  const names = py.sorted(glob(at(pypath.join(folder, 'poses')), '.png').map(stem).filter((name) => !name.endsWith(BLINK_SUFFIX)))
  const mouths = pypath.join(folder, 'mouths')
  const withMouths = isDirectory(at(mouths)) ? py.sorted(readdirSync(at(mouths)).filter((name) => isDirectory(at(pypath.join(mouths, name))))) : []
  for (const name of py.sorted(new Set([...withMouths, ...mouthFit.keys(), ...blinkFit.keys()]))) {
    if (!names.includes(name)) throw new PresenterError(`${shown}: no pose PNG poses/${name}.png`)
  }
  for (const name of mouthFit.keys()) {
    if (!withMouths.includes(name)) throw new PresenterError(`${shown}: no mouth patches mouths/${name}/ for ${name} of ${MOUTH_FIT}`)
  }
  const poses: Pose[] = []
  for (const name of names) {
    if (!withMouths.includes(name)) {
      poses.push({ name, plainReason: 'no mouths' })
      continue
    }
    for (const viseme of VISEMES) {
      if (!pypath.isFile(at(pypath.join(mouths, name, `${viseme}.png`)))) throw new PresenterError(`${shown}: no mouth patch mouths/${name}/${viseme}.png`)
    }
    if (!mouthFit.has(name)) throw new PresenterError(`${shown}: ${MOUTH_FIT} has no entry for ${name}`)
    const blinks = pypath.isFile(at(pypath.join(folder, 'poses', `${name}${BLINK_SUFFIX}.png`)))
    if (blinks && !blinkFit.has(name)) throw new PresenterError(`${shown}: ${BLINK_FIT} has no entry for ${name}`)
    const mouthScore = mouthFit.get(name)!.get('score')!
    const score = blinks ? pyMin(mouthScore, blinkFit.get(name)!.get('score')!) : pyMin(mouthScore, 1n)
    const blink = blinks ? blinkFit.get(name)!.get('blink') : undefined
    if (!blinks) poses.push({ name, plainReason: 'no blink frame' })
    else if (!(blink === undefined ? true : py.truthy(blink))) poses.push({ name, plainReason: `blink false in ${BLINK_FIT}` })
    else if (number(score) < MATCH) poses.push({ name, plainReason: `fit score ${pyNumber(score)} under ${MATCH}` })
    else poses.push({ name, plainReason: null })
  }
  return [poses, mouthFit, blinkFit]
}

/** A JSON number (or bool) as a float, for the comparisons. */
function number(value: py.Py): number {
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'number') return value
  throw new PresenterError(`not a number: ${py.repr(value)}`)
}

/** Python's min(a, b): the first of the smallest. */
function pyMin(a: py.Py, b: py.Py): py.Py {
  return number(b) < number(a) ? b : a
}

/** mouth-fit.json and blink-fit.json of the mascot, each empty when the file is not there; stops
 * on one that is not a table of poses. */
function fits(folder: string, cwd: string): [Table, Table] {
  const found: Table[] = []
  for (const name of [MOUTH_FIT, BLINK_FIT]) {
    const file = pypath.join(folder, name)
    if (!pypath.isFile(absolute(cwd, file))) {
      found.push(new Map())
      continue
    }
    let table: py.Py
    try {
      table = readJson(file, cwd)
    } catch (error) {
      if (error instanceof PyError) throw new PresenterError(`${file}: not JSON (${error.message})`)
      throw error
    }
    if (!py.isDict(table) || ![...table.values()].every((entry) => py.isDict(entry) && entry.has('score'))) {
      throw new PresenterError(`${file}: not a table pose = {x, y, …, score}`)
    }
    found.push(table as Table)
  }
  return [found[0]!, found[1]!]
}

/** The mouth patches and the eyelid patch of a talking pose, written into the outfit folder, and
 * its fit file, whose `sheet` fields name the sources kept in `sourceDir` (relative to the outfit
 * folder). */
async function talking(folder: string, target: string, pose: string, mouth: py.PyDict, blink: py.PyDict, sourceDir: string, cwd: string): Promise<py.PyDict> {
  const at = (path: string): string => absolute(cwd, path)
  const pixels = plane(await read(at(pypath.join(folder, 'poses', `${pose}.png`)), 4))
  mkdirSync(pypath.join(target, 'mouths', pose), { recursive: true })
  const mouths = new Map<string, py.Py>()
  for (const viseme of VISEMES) {
    const file = `mouths/${pose}/${viseme}.png`
    const source = at(pypath.join(folder, file))
    const [width, height] = await size(source)
    let box: py.PyDict
    if (width === pixels.width && height === pixels.height) {
      // A patch the size of the pose: its opaque box, where it is on the pose.
      const patch = await read(source, 4)
      const [left, top, right, bottom] = bbox(patch.data, width, height) ?? [0, 0, 1, 1]
      await writePng(pypath.join(target, file), cropBytes(patch.data, width, left, top, right, bottom))
      box = boxEntries({ x: left, y: top, w: right - left, h: bottom - top })
    } else {
      copyFileSync(source, pypath.join(target, file))
      box = new Map<string, py.Py>([
        ['x', mouth.get('x')!],
        ['y', mouth.get('y')!],
        ['w', BigInt(width)],
        ['h', BigInt(height)],
      ])
    }
    mouths.set(viseme, new Map<string, py.Py>([['file', file], ...box]))
  }
  const head = await headBox(folder, blink, pixels, cwd)
  const file = PATCH(pose)
  const [eyelidPatch, box] = await eyelid(pypath.join(folder, 'poses', `${pose}${BLINK_SUFFIX}.png`), pixels, head, cwd)
  mkdirSync(pypath.parent(pypath.join(target, file)), { recursive: true })
  await writePng(pypath.join(target, file), eyelidPatch)
  return new Map<string, py.Py>([
    ['pose', pose],
    ['sheet', `${sourceDir}/${MOUTH_FIT}`],
    ['scale', blink.get('scale')!],
    ['match', mouth.get('score')!],
    ['head', boxEntries(head)],
    ['mouths', mouths],
    [
      'eyelids',
      boxEntries(
        box,
        new Map<string, py.Py>([
          ['file', file],
          ['sheet', `${sourceDir}/poses/${pose}${BLINK_SUFFIX}.png`],
          ['scale', blink.get('scale')!],
          ['match', blink.get('score')!],
        ]),
      ),
    ],
  ])
}

/** Pillow's getbbox() of an RGBA image: the box of the pixels whose alpha is not zero, as
 * (left, top, right, bottom); null when they are all transparent. */
function bbox(data: Uint8Array, width: number, height: number): [number, number, number, number] | null {
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!data[(y * width + x) * 4 + 3]) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  return right < 0 ? null : [left, top, right + 1, bottom + 1]
}

function cropBytes(data: Uint8Array, width: number, left: number, top: number, right: number, bottom: number): { width: number; height: number; channels: number; data: Uint8Array } {
  const w = right - left
  const h = bottom - top
  const out = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) out.set(data.subarray(((top + y) * width + left) * 4, ((top + y) * width + right) * 4), y * w * 4)
  return { width: w, height: h, channels: 4, data: out }
}

/** Python's round() of a JSON number: an int as it is, a float to the nearest, ties to even. */
function roundNumber(value: py.Py): number {
  return typeof value === 'bigint' ? Number(value) : pyround(number(value))
}

/** The head on the pose from blink-fit.json: at its x, y, the size of the mascot's face times its
 * scale; without the faces, the size of the pose times its scale. Inside the pose either way. */
async function headBox(folder: string, blink: py.PyDict, pixels: Plane, cwd: string): Promise<Box> {
  const { width, height } = pixels
  const x = roundNumber(blink.get('x')!)
  const y = roundNumber(blink.get('y')!)
  const face = FACES.map((name) => absolute(cwd, pypath.join(folder, name))).find((path) => pypath.isFile(path))
  const [fw, fh] = face === undefined ? [width, height] : await size(face)
  const scale = number(blink.get('scale')!)
  const w = pyround(fw * scale)
  const h = pyround(fh * scale)
  return { x, y, w: Math.max(Math.min(w, width - x), 1), h: Math.max(Math.min(h, height - y), 1) }
}

/** The eyelid patch and its box in pose pixels: where the blink frame differs from the pose
 * inside the upper half of the head, in the window of `mouths`, feathered and clamped to the
 * pose. Stops on a blink frame of another size or with no closed eyes. */
async function eyelid(blinkFile: string, pixels: Plane, head: Box, cwd: string): Promise<[ReturnType<typeof clamped>, Box]> {
  const closed = plane(await read(absolute(cwd, blinkFile), 4))
  if (closed.width !== pixels.width || closed.height !== pixels.height) throw new PresenterError(`${blinkFile}: not the size of its pose`)
  const { x, y, w, h } = head
  const open = crop(pixels, y, y + h, x, x + w)
  const shut = crop(closed, y, y + h, x, x + w)
  let differs = false
  const rows = Math.min(Math.trunc(h * BELOW), open.height)
  for (let i = 0; i < rows * open.width && !differs; i++) {
    for (let b = 0; b < 4; b++) if (Math.abs(shut.data[i * 4 + b]! - open.data[i * 4 + b]!) > CHANGE) differs = true
  }
  if (!differs) throw new PresenterError(`${blinkFile}: the eyes do not differ from the pose in the head of ${BLINK_FIT}`)
  const [top, bottom, left, right] = window(blinkFile, open, [shut], LAYOUT)
  const box: Box = { x: x + left, y: y + top, w: right - left, h: bottom - top }
  const [mask] = feather(bottom - top, right - left)
  const alpha: Plane = { width: pixels.width, height: pixels.height, channels: 1, data: pixels.data.filter((_, i) => i % 4 === 3) }
  return [clamped(crop(shut, top, bottom, left, right), mask, alpha, box), box]
}


/** What the import made of each pose, of the faces (null without faces/) and the lines of what
 * else it kept, and the `[presenter]` values to paste. */
export function summary(poses: Pose[], outfit: string, faces: string[] | null, keptLines: string[]): string {
  const lines: string[] = []
  for (const pose of poses) lines.push(pose.plainReason ? `plain: ${pose.name} (${pose.plainReason})` : `talking: ${pose.name} (mouths and eyelids)`)
  if (faces === null) lines.push('expressions: none (the mascot has no faces/)')
  else lines.push(`expressions: ${faces.join(', ') || 'none (only mouth faces in faces/)'}`)
  lines.push(...keptLines)
  const talkingPoses = poses.filter((pose) => !pose.plainReason).map((pose) => pose.name)
  lines.push('', '# paste into brand.toml, beside folder and base_outfit:', '[presenter]', `poses = ${py.dumps(poses.map((pose) => pose.name), undefined, true)}`)
  if (faces?.length) lines.push(`expressions = [${py.dumps(faces, undefined, true)}]`)
  if (talkingPoses.length) lines.push('', '[presenter.talking]', `${outfit} = ${py.dumps(talkingPoses, undefined, true)}`)
  return lines.join('\n')
}
