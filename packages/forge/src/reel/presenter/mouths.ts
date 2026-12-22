/**
 * The mouth patches of one talking pose from its mouth sheet, for the lip sync of the presenter
 * (ReelForge's mouths.py). The mouth sheet is a 4×2 grid of equal cells on a white background,
 * one head per cell at the angle of the pose, the same head at the same size in every cell, only
 * the mouth changing:
 *
 *     neutral   closed   small   open
 *     wide      round    fv      (empty)
 *
 * `mouths` finds the window where the mouths differ from the neutral head, finds the neutral
 * head on the pose (normalized cross-correlation over scales), and writes into the outfit folder
 * `mouths/<pose>/<viseme>.png` (the six patches, RGBA, feathered, at the size of the pose),
 * `mouth-fit-<pose>.json` (where they go, in pose pixels) and `mouth-sheet-<pose>.<ext>` (the
 * sheet, kept to redo the cut).
 *
 * Derived from mouth-fit.py of Talking Explainer (https://github.com/brewed-ops/talking-explainer),
 * MIT License, Copyright (c) 2026 Kenneth Villar, through ReelForge's reimplementation.
 */

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve as absolute } from 'node:path'
import { brand, py, pyjson, pypath, type Presenter } from '../../project/index.ts'
import { fixed, round as pyRound } from '../../util/pyformat.ts'
import { PresenterError } from './errors.ts'
import { Correlator } from './fft.ts'
import { read, writePng } from './image.ts'
import { geomspace, linspace, mean, median, pairwise, pyround } from './numpy.ts'
import { grown, INK } from './outfit.ts'
import { resize, resizeFloat, type Bytes, type Floats } from './pillow.ts'
import { VISEMES } from './presenter.ts'

/** The cells of the sheet: the neutral head, then the visemes of the lip sync with a patch. */
export const CELLS = ['neutral', ...VISEMES]
export const COLUMNS = 4
export const ROWS = 2
/** The sheet kept in the outfit folder, beside the fit file. */
export const MOUTH_SHEET = (pose: string): string => `mouth-sheet-${pose}`
/** A colour difference above this (0-255, on any channel) is a mouth that changes. */
export const CHANGE = 60
/** The mouth is in the lower part of the head, below the eyes. */
export const BELOW = 0.5
/** The white kept around each head of the sheet, and how far a head is moved to align it. */
export const MARGIN = 6
export const ALIGN = 8
/** The window around the mouths, grown from their box; its feather, in fractions of its radius. */
export const GROW_Y = 1.45
export const GROW_X = 1.35
export const FEATHER = 0.28
/** The head on the pose: its upper half at least this fraction of the pose's height, searched
 * first on a copy of the pose this many pixels long, with this many scales; then the least match
 * accepted. */
export const HEAD = 1 / 24
export const SEARCH = 400
export const STEPS = 80
export const MATCH = 0.5

/** A sheet of heads to cut patches from: its cells (the neutral head first), its grid, how the
 * message of an empty cell describes it, whether the patches are on the upper half of the head
 * (the eyes) or on the lower one (the mouth), and what they are, for the messages. */
export interface Layout {
  cells: string[]
  columns: number
  rows: number
  described: string
  upper: boolean
  what: string
}

export const MOUTH_LAYOUT: Layout = {
  cells: CELLS,
  columns: COLUMNS,
  rows: ROWS,
  described: `a mouth sheet is a 4×2 grid of the same head on white, ${CELLS.join(', ')} and an empty cell`,
  upper: false,
  what: 'the mouths',
}

/** A float image of `channels` channels (numpy's float64 arrays of the Python code). */
export interface Plane {
  width: number
  height: number
  channels: number
  data: Float64Array
}

/** A box on the pose, in pose pixels. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** The fit of a sheet on a pose: scale and match as written (rounded), the head on the pose. */
export interface Fit {
  scale: number
  match: number
  head: Box
}

/** A patch, RGBA at its size on the pose, and its box. */
export interface Patch {
  image: Bytes
  box: Box
}

/** `mouths(sheet, outfit, pose)`: the six mouth patches of `pose` in the outfit and its fit file,
 * from `sheet` (a path from `cwd`); returns the line it prints, the fit file. */
export async function mouths(presenter: Presenter, sheet: string, outfit: string, pose: string, cwd: string): Promise<string> {
  if (!presenter.poses.includes(pose)) throw new PresenterError(`the brand pack has no pose «${pose}» (presenter.poses of brand.toml)`)
  const folder = pypath.join(presenter.folder, outfit)
  const posePng = pypath.join(folder, `${pose}.png`)
  if (!pypath.isFile(absolute(cwd, posePng))) throw new PresenterError(`outfit «${outfit}» without the pose ${pose} (${folder})`)
  const [fit, patches] = await fitted(sheet, posePng, cwd)
  mkdirSync(absolute(cwd, folder, 'mouths', pose), { recursive: true })
  const kept = pypath.join(folder, `${MOUTH_SHEET(pose)}${suffix(sheet)}`)
  const target = brand.fitFile(presenter, outfit, pose)
  const eyelids = previous(absolute(cwd, target)).get('eyelids')
  const written = new Map<string, py.Py>([
    ['pose', pose],
    ['sheet', pypath.name(kept)],
    ...fitEntries(fit),
  ])
  const boxes = new Map<string, py.Py>()
  for (const [n, viseme] of VISEMES.entries()) {
    const { image, box } = patches[n]!
    const file = `mouths/${pose}/${viseme}.png`
    await writePng(absolute(cwd, folder, file), image)
    boxes.set(viseme, boxEntries(box, new Map<string, py.Py>([['file', file]])))
  }
  written.set('mouths', boxes)
  if (eyelids !== undefined) written.set('eyelids', eyelids)
  if (pypath.resolve(sheet, cwd) !== pypath.resolve(kept, cwd)) copyFileSync(absolute(cwd, sheet), absolute(cwd, kept))
  writeFileSync(absolute(cwd, target), py.dumps(written, 2, true) + '\n')
  return target
}

/** The fields scale, match and head of a fit file, in their order. */
export function fitEntries(fit: Fit): Array<[string, py.Py]> {
  return [
    ['scale', fit.scale],
    ['match', fit.match],
    ['head', boxEntries(fit.head)],
  ]
}

/** x, y, w and h of a box (integers), after the `before` entries. */
export function boxEntries(box: Box, before = new Map<string, py.Py>()): py.PyDict {
  for (const key of ['x', 'y', 'w', 'h'] as const) before.set(key, BigInt(box[key]))
  return before
}

/** Path(path).suffix */
export function suffix(path: string): string {
  const name = pypath.name(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot) : ''
}

/** The fit file already written for a pose; empty without one or if it cannot be read. */
export function previous(fit: string): py.PyDict {
  let found: py.Py
  try {
    found = pyjson.loads(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(fit)).replace(/\r\n?/g, '\n'))
  } catch {
    return new Map()
  }
  return py.isDict(found) ? found : new Map()
}

/** The fit of the patches of `sheet` on `pose` (scale, match, head) and, per cell after the
 * neutral head, its patch and its box in pose pixels. Stops if the sheet cannot be read. */
export async function fitted(sheet: string, pose: string, cwd: string, layout: Layout = MOUTH_LAYOUT): Promise<[Fit, Patch[]]> {
  let rgb: Plane
  try {
    rgb = plane(await read(absolute(cwd, sheet), 3))
  } catch {
    throw new PresenterError(`${pypath.normal(sheet)}: not an image`)
  }
  const heads = cutHeads(sheet, rgb, layout)
  const neutral = heads[0]!
  const [top, bottom, left, right] = window(sheet, neutral, heads.slice(1), layout)
  const onPose = plane(await read(absolute(cwd, pose), 4))
  const flat = flattened(onPose)
  // The head is found by its upper part, hair and eyes: below it the pose has a neck and a body
  // the sheet does not have, and the mouth there may differ.
  const h = neutral.height
  const w = neutral.width
  const upper = crop(grey(neutral), MARGIN, Math.trunc(h * BELOW), MARGIN, w - MARGIN)
  let [x, y, scale, match] = located(upper, grey(flat))
  x = x - MARGIN * scale
  y = y - MARGIN * scale
  if (match < MATCH) {
    throw new PresenterError(`${pypath.normal(pose)}: the neutral head of ${pypath.normal(sheet)} is not on the pose (match ${fixed(match, 2)}, needs ${MATCH})`)
  }
  const box: Box = {
    x: pyround(x + left * scale),
    y: pyround(y + top * scale),
    w: Math.max(pyround((right - left) * scale), 1),
    h: Math.max(pyround((bottom - top) * scale), 1),
  }
  const [mask, ring] = feather(bottom - top, right - left)
  const poseAlpha = channel(onPose, 3)
  const patches: Patch[] = []
  for (const head of heads.slice(1)) {
    let piece = crop(head, top, bottom, left, right)
    piece = await skinMatched(piece, ring, onPose, box)
    patches.push({ image: clamped(piece, mask, poseAlpha, box), box })
  }
  const fit: Fit = {
    scale: pyRound(scale, 4),
    match: pyRound(match, 4),
    head: { x: pyround(x), y: pyround(y), w: pyround(w * scale), h: pyround(h * scale) },
  }
  return [fit, patches]
}

/** The 8-bit pixels as float64, as `.astype(np.float64)`. */
export function plane(image: Bytes): Plane {
  return { width: image.width, height: image.height, channels: image.channels, data: Float64Array.from(image.data) }
}

/** The pose over white: colour × alpha + 255 × (1 - alpha). */
function flattened(pose: Plane): Plane {
  const n = pose.width * pose.height
  const data = new Float64Array(n * 3)
  for (let i = 0; i < n; i++) {
    const alpha = pose.data[i * 4 + 3]! / 255
    for (let b = 0; b < 3; b++) data[i * 3 + b] = pose.data[i * 4 + b]! * alpha + 255 * (1 - alpha)
  }
  return { width: pose.width, height: pose.height, channels: 3, data }
}

/** One channel of an image, as a one-channel plane. */
export function channel(image: Plane, index: number): Plane {
  const n = image.width * image.height
  const data = new Float64Array(n)
  for (let i = 0; i < n; i++) data[i] = image.data[i * image.channels + index]!
  return { width: image.width, height: image.height, channels: 1, data }
}

/** image[top:bottom, left:right], numpy's slice (clipped to the image). */
export function crop(image: Plane, top: number, bottom: number, left: number, right: number): Plane {
  const clip = (v: number, size: number): number => (v < 0 ? Math.max(size + v, 0) : Math.min(v, size))
  const t = clip(top, image.height)
  const b = Math.max(clip(bottom, image.height), t)
  const l = clip(left, image.width)
  const r = Math.max(clip(right, image.width), l)
  const width = r - l
  const height = b - t
  const c = image.channels
  const data = new Float64Array(width * height * c)
  for (let y = 0; y < height; y++) data.set(image.data.subarray(((t + y) * image.width + l) * c, ((t + y) * image.width + r) * c), y * width * c)
  return { width, height, channels: c, data }
}

/** The grey of an RGB image (0-255): 0.299 R + 0.587 G + 0.114 B. */
export function grey(rgb: Plane): Plane {
  const n = rgb.width * rgb.height
  const data = new Float64Array(n)
  const c = rgb.channels
  for (let i = 0; i < n; i++) data[i] = rgb.data[i * c]! * 0.299 + rgb.data[i * c + 1]! * 0.587 + rgb.data[i * c + 2]! * 0.114
  return { width: rgb.width, height: rgb.height, channels: 1, data }
}

/** The heads of the sheet, all the size of the neutral one and aligned to it by translation on
 * the half of the head without the patches. Stops on an empty cell. */
export function cutHeads(sheet: string, rgb: Plane, layout: Layout = MOUTH_LAYOUT): Plane[] {
  const h = rgb.height
  const w = rgb.width
  const shade = grey(rgb).data
  const threshold = (INK * 255) / 100
  const boxes: Array<[number, number, number, number]> = []
  for (const [n, name] of layout.cells.entries()) {
    const row = Math.floor(n / layout.columns)
    const column = n % layout.columns
    const top = Math.floor((row * h) / layout.rows)
    const left = Math.floor((column * w) / layout.columns)
    const bottom = Math.floor(((row + 1) * h) / layout.rows)
    const right = Math.floor(((column + 1) * w) / layout.columns)
    let ys = [Infinity, -Infinity]
    let xs = [Infinity, -Infinity]
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        if (shade[y * w + x]! < threshold) {
          ys = [Math.min(ys[0]!, y), Math.max(ys[1]!, y)]
          xs = [Math.min(xs[0]!, x), Math.max(xs[1]!, x)]
        }
      }
    }
    if (ys[0] === Infinity) throw new PresenterError(`${pypath.normal(sheet)}: cell ${n + 1} (${name}) is empty: ${layout.described}`)
    boxes.push([ys[0]!, ys[1]! + 1, xs[0]!, xs[1]! + 1])
  }
  const pad = MARGIN + ALIGN + Math.max(h, w)
  const [top0, bottom0, left0, right0] = boxes[0]!
  const size: [number, number] = [bottom0 - top0 + 2 * MARGIN, right0 - left0 + 2 * MARGIN]
  // A crop of the sheet padded with white, `pad` on every side.
  const at = (y: number, x: number): Plane => {
    const data = new Float64Array(size[0] * size[1] * 3).fill(255)
    for (let dy = 0; dy < size[0]; dy++) {
      const sy = y + dy
      if (sy < 0 || sy >= h) continue
      for (let dx = 0; dx < size[1]; dx++) {
        const sx = x + dx
        if (sx < 0 || sx >= w) continue
        for (let b = 0; b < 3; b++) data[(dy * size[1] + dx) * 3 + b] = rgb.data[(sy * w + sx) * 3 + b]!
      }
    }
    return { width: size[1], height: size[0], channels: 3, data }
  }
  const neutral = at(top0 - MARGIN, left0 - MARGIN)
  const middle = Math.trunc(size[0] * BELOW)
  const [from, to] = layout.upper ? [middle, size[0]] : [0, middle]
  const steady = (head: Plane): Float64Array => crop(grey(head), from, to, 0, size[1]).data
  const upper = steady(neutral)
  const heads = [neutral]
  for (const [top, , left] of boxes.slice(1)) {
    const y0 = top - MARGIN
    const x0 = left - MARGIN
    let best: [number, number] = [y0 - ALIGN, x0 - ALIGN]
    let least = Infinity
    for (let dy = -ALIGN; dy <= ALIGN; dy++) {
      for (let dx = -ALIGN; dx <= ALIGN; dx++) {
        const here = steady(at(y0 + dy, x0 + dx))
        const diff = new Float64Array(here.length)
        for (let i = 0; i < here.length; i++) diff[i] = Math.abs(here[i]! - upper[i]!)
        const score = mean(diff)
        if (score < least) {
          least = score
          best = [y0 + dy, x0 + dx]
        }
      }
    }
    heads.push(at(best[0], best[1]))
  }
  return heads
}

/** The window of the patches on the heads (top, bottom, left, right): the box of the pixels
 * where a head differs from the neutral one, below the eyes for the mouths (above the middle of
 * the head for the eyes), grown so its feather stays on the skin around. Stops if no head
 * differs. */
export function window(sheet: string, neutral: Plane, others: Plane[], layout: Layout = MOUTH_LAYOUT): [number, number, number, number] {
  const h = neutral.height
  const w = neutral.width
  const c = neutral.channels
  let changed: Uint8Array = new Uint8Array(h * w)
  for (const head of others) {
    for (let i = 0; i < h * w; i++) {
      let most = -Infinity
      for (let b = 0; b < c; b++) most = Math.max(most, Math.abs(head.data[i * c + b]! - neutral.data[i * c + b]!))
      if (most > CHANGE) changed[i] = 1
    }
  }
  const middle = Math.trunc(h * BELOW)
  if (layout.upper) changed.fill(0, middle * w)
  else changed.fill(0, 0, middle * w)
  // An opening: the stray pixels of the edges go.
  changed = grown(not(grown(not(changed), w, 1)), w, 1)
  let ys = [Infinity, -Infinity]
  let xs = [Infinity, -Infinity]
  for (let i = 0; i < h * w; i++) {
    if (!changed[i]) continue
    const y = Math.floor(i / w)
    const x = i % w
    ys = [Math.min(ys[0]!, y), Math.max(ys[1]!, y)]
    xs = [Math.min(xs[0]!, x), Math.max(xs[1]!, x)]
  }
  if (ys[0] === Infinity) throw new PresenterError(`${pypath.normal(sheet)}: ${layout.what} do not differ from the neutral head (cell 1)`)
  const cy = (ys[0]! + ys[1]! + 1) / 2
  const cx = (xs[0]! + xs[1]! + 1) / 2
  const hh = ((ys[1]! + 1 - ys[0]!) / 2) * GROW_Y + 0.02 * h
  const hw = ((xs[1]! + 1 - xs[0]!) / 2) * GROW_X + 0.02 * w
  return [Math.max(Math.trunc(cy - hh), 0), Math.min(Math.ceil(cy + hh), h), Math.max(Math.trunc(cx - hw), 0), Math.min(Math.ceil(cx + hw), w)]
}

function not(mask: Uint8Array): Uint8Array {
  return mask.map((v) => (v ? 0 : 1))
}

/** The elliptical mask of a window of h×w (1 inside, fading to 0 at its edge) and the ring just
 * inside its edge where the skin is sampled. */
export function feather(h: number, w: number): [Float64Array, Uint8Array] {
  const mask = new Float64Array(h * w)
  const ring = new Uint8Array(h * w)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = (y + 0.5 - h / 2) / (h / 2)
      const b = (x + 0.5 - w / 2) / (w / 2)
      const r = Math.sqrt(a * a + b * b)
      mask[y * w + x] = Math.min(Math.max((1 - r) / FEATHER, 0), 1)
      ring[y * w + x] = r > 0.85 && r < 1 ? 1 : 0
    }
  }
  return [mask, ring]
}

/** The patch from `piece`, the window cut from a head (RGB, or RGBA keeping its own alpha): the
 * feather `mask` as its alpha, resized to the box on the pose (Lanczos) and clamped to the alpha
 * of the pose under it. */
export function clamped(piece: Plane, mask: Float64Array, poseAlpha: Plane, box: Box): Bytes {
  const n = piece.width * piece.height
  const c = piece.channels
  const rgba = new Uint8Array(n * 4)
  const byte = (v: number): number => Math.trunc(Math.min(Math.max(v, 0), 255))
  for (let i = 0; i < n; i++) {
    for (let b = 0; b < 3; b++) rgba[i * 4 + b] = byte(piece.data[i * c + b]!)
    const feathered = mask[i]! * 255
    rgba[i * 4 + 3] = byte(c === 3 ? feathered : Math.min(piece.data[i * c + 3]!, feathered))
  }
  const image = resize({ width: piece.width, height: piece.height, channels: 4, data: rgba }, box.w, box.h, 'lanczos')
  const under = underBox(poseAlpha, box)
  for (let i = 0; i < box.w * box.h; i++) image.data[i * 4 + 3] = Math.trunc(Math.min(image.data[i * 4 + 3]!, under.data[i]!))
  return image
}

/** The patch with its colours scaled so the skin of its ring matches the skin of the pose under
 * it: a sheet drawn in other light does not show its edge. */
export async function skinMatched(piece: Plane, ring: Uint8Array, onPose: Plane, box: Box): Promise<Plane> {
  const h = piece.height
  const w = piece.width
  const under = underBox(onPose, box)
  const bytes = { width: under.width, height: under.height, channels: 4, data: Uint8Array.from(under.data) }
  const resized = resize(bytes, w, h)
  const skin: number[] = []
  for (let i = 0; i < h * w; i++) if (ring[i] && resized.data[i * 4 + 3]! > 127) skin.push(i)
  if (skin.length < 8) return piece
  const ratio: number[] = []
  for (let b = 0; b < 3; b++) {
    const pose = median(skin.map((i) => resized.data[i * 4 + b]!))
    const sheet = median(skin.map((i) => piece.data[i * 3 + b]!))
    ratio.push(Math.min(Math.max(pose / Math.max(sheet, 1), 0.5), 2))
  }
  const data = new Float64Array(piece.data.length)
  for (let i = 0; i < h * w; i++) for (let b = 0; b < 3; b++) data[i * 3 + b] = piece.data[i * 3 + b]! * ratio[b]!
  return { ...piece, data }
}

/** The part of the pose under the box, transparent (zero) where the box leaves the pose. */
export function underBox(image: Plane, box: Box): Plane {
  const c = image.channels
  const data = new Float64Array(box.w * box.h * c)
  for (let y = 0; y < box.h; y++) {
    const sy = box.y + y
    if (sy < 0 || sy >= image.height) continue
    for (let x = 0; x < box.w; x++) {
      const sx = box.x + x
      if (sx < 0 || sx >= image.width) continue
      for (let b = 0; b < c; b++) data[(y * box.w + x) * c + b] = image.data[(sy * image.width + sx) * c + b]!
    }
  }
  return { width: box.w, height: box.h, channels: c, data }
}

/** Where the head `template` is on `image` (x, y of its top left corner), at which scale, and how
 * well it matches: first over the scales on a small copy of the image, then at full size around
 * the best. */
export function located(template: Plane, image: Plane): [number, number, number, number] {
  const small = Math.max(Math.max(image.height, image.width) / SEARCH, 1)
  const reduced = resized(image, 1 / small)
  const coarseSearch = new Search(reduced.data, reduced.height, reduced.width, true)
  let best: [number, number, number, number] = [-1, 0, 0, 1]
  const least = (HEAD * image.height) / template.height
  const most = Math.min(image.height / template.height, image.width / template.width)
  for (const scale of geomspace(least, Math.max(most, least), STEPS)) {
    const found = coarseSearch.best(resized(template, scale / small))
    if (found && found[0] > best[0]) best = [found[0], found[1] * small, found[2] * small, scale]
  }
  const [, y, x, coarse] = best
  if (best[0] < 0) return [0, 0, 1, -1]
  best = [-1, y, x, coarse]
  const reach = Math.trunc(Math.ceil(2 * small)) + 2
  for (const factor of linspace(0.95, 1.05, 11)) {
    const scale = coarse * factor
    const piece = resized(template, scale)
    const top = Math.max(Math.trunc(y) - reach, 0)
    const left = Math.max(Math.trunc(x) - reach, 0)
    const area = crop(image, top, Math.trunc(y) + piece.height + reach, left, Math.trunc(x) + piece.width + reach)
    const found = new Search(area.data, area.height, area.width, false).best(piece)
    if (found && found[0] > best[0]) best = [found[0], top + found[1], left + found[2], scale]
  }
  const [match, by, bx, scale] = best
  return [bx, by, scale, match]
}

/** A grey image resized by `factor` (Pillow's bilinear on a float32 copy). */
export function resized(image: Plane, factor: number): Floats {
  const width = Math.max(pyround(image.width * factor), 1)
  const height = Math.max(pyround(image.height * factor), 1)
  return resizeFloat({ width: image.width, height: image.height, data: Float32Array.from(image.data) }, width, height, 'bilinear')
}

/** The normalized cross-correlation of templates over one image (mouths.py's best_match): the
 * image's transform and its running sums are computed once. `single`: the image is float32,
 * and numpy computes in float32. */
export class Search {
  private readonly correlator: Correlator
  private readonly total: Float64Array
  private readonly squares: Float64Array

  readonly height: number
  readonly width: number
  readonly single: boolean
  constructor(
    data: ArrayLike<number>,
    height: number,
    width: number,
    single: boolean,
  ) {
    this.height = height
    this.width = width
    this.single = single
    this.correlator = new Correlator(data, height, width)
    const f = single ? Math.fround : (v: number): number => v
    const squared = Float64Array.from(data, (v) => f(v * v))
    this.total = cumulative(data, height, width, f)
    this.squares = cumulative(squared, height, width, f)
  }

  /** The best normalized cross-correlation of `template` (float32) over the image, with its row
   * and column; null when the template does not fit or is flat. */
  best(template: Floats): [number, number, number] | null {
    const { height: th, width: tw } = template
    const { height: h, width: w, single } = this
    if (th < 8 || tw < 8 || th > h || tw > w) return null
    const f = single ? Math.fround : (v: number): number => v
    const average = mean(template.data, true)
    const t = template.data.map((v) => Math.fround(v - average))
    const norm = Math.fround(Math.sqrt(pairwise(t.map((v) => Math.fround(v * v)), 0, t.length, 1, true)))
    if (norm === 0) return null
    const products = this.correlator.products(t, th, tw)
    const outH = h - th + 1
    const outW = w - tw + 1
    const count = th * tw
    // numpy makes 1e-6 * norm float32 (norm is), and the floor 1e-12 float32 on a float32 image.
    const floor = Math.fround(Math.fround(1e-6) * norm)
    const tiny = single ? Math.fround(1e-12) : 1e-12
    let best = -Infinity
    let row = 0
    let column = 0
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const sums = windowSum(this.total, w, y, x, th, tw, f)
        const squares = windowSum(this.squares, w, y, x, th, tw, f)
        const spread = f(Math.sqrt(Math.max(f(squares - f(f(sums * sums) / count)), 0)))
        let score = -1
        if (spread > floor) score = f(f(products[y * outW + x]!) / Math.max(f(spread * norm), tiny))
        if (score > best) {
          best = score
          row = y
          column = x
        }
      }
    }
    return [best, row, column]
  }
}

/** `np.pad(image.cumsum(0).cumsum(1), ((1, 0), (1, 0)))`, each sum rounded by `f`. */
function cumulative(data: ArrayLike<number>, h: number, w: number, f: (v: number) => number): Float64Array {
  const total = new Float64Array((h + 1) * (w + 1))
  const columns = new Float64Array(h * w)
  for (let x = 0; x < w; x++) {
    let running = 0
    for (let y = 0; y < h; y++) {
      running = y === 0 ? f(data[x]!) : f(running + data[y * w + x]!)
      columns[y * w + x] = running
    }
  }
  for (let y = 0; y < h; y++) {
    let running = 0
    for (let x = 0; x < w; x++) {
      running = x === 0 ? columns[y * w]! : f(running + columns[y * w + x]!)
      total[(y + 1) * (w + 1) + x + 1] = running
    }
  }
  return total
}

/** The sum of a th×tw window from its top left corner, from the running sums: numpy's
 * total[th:, tw:] - total[:-th, tw:] - total[th:, :-tw] + total[:-th, :-tw]. */
function windowSum(total: Float64Array, w: number, y: number, x: number, th: number, tw: number, f: (v: number) => number): number {
  const row = (r: number): number => r * (w + 1)
  const a = total[row(y + th) + x + tw]!
  const b = total[row(y) + x + tw]!
  const c = total[row(y + th) + x]!
  const d = total[row(y) + x]!
  return f(f(f(a - b) - c) + d)
}
