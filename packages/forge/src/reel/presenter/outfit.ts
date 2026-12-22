/**
 * The poses or the expressions of an outfit of the presenter from a ChatGPT sheet (ReelForge's
 * outfit.py). Like ReelForge it runs ImageMagick 7 (`magick`: the ink mask of the sheet and the
 * trim of each cut-out) and rembg through uvx (the cut-out itself, with the model for illustrated
 * characters); the rest (the pieces of ink, the cell of each, the tiles, the marks put back) is
 * computed here.
 */

import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as joinPath, resolve as absolute } from 'node:path'
import { pypath, type Presenter } from '../../project/index.ts'
import { PresenterError } from './errors.ts'
import { read, readGrey, writePng } from './image.ts'
import { suffix } from './mouths.ts'
import type { Bytes } from './pillow.ts'

/** A pixel darker than this (in percent of white) is ink: the rest is the background. */
export const INK = 94
/** The white around each cut-out figure, and how much the pieces of the other figures are grown
 * before whitening them, so their blurred edge does not stay. */
export const MARGIN = 12
export const FRINGE = 2
/** The names the sheets keep in the outfit folder, to redo the cut-outs. */
export const POSE_SHEET = 'foglio'
export const EXPRESSION_SHEET = 'espressioni'

/** How the external tools run: the command line, which stops with one line when it fails. */
export type Tools = (command: string[]) => Promise<void>

/** The tools on PATH, their output on the terminal, as subprocess.run(check=True). */
export const TOOLS: Tools = (command) =>
  new Promise((done, failed) => {
    const child = spawn(command[0]!, command.slice(1), { stdio: 'inherit' })
    child.on('error', (error: NodeJS.ErrnoException) =>
      failed(new PresenterError(error.code === 'ENOENT' ? `${command[0]}: not found (it is needed to cut the sheets)` : `${command[0]}: ${error.message}`)),
    )
    child.on('close', (code) => (code === 0 ? done() : failed(new PresenterError(`${command.join(' ')}: exit code ${code}`))))
  })

/** The six poses of the outfit from its sheet, which stays in the folder as `foglio.*`. */
export async function outfit(presenter: Presenter, sheet: string, name: string, cwd: string, tools: Tools = TOOLS): Promise<string> {
  return cut(sheet, pypath.join(presenter.folder, name), presenter.poses, POSE_SHEET, cwd, tools)
}

/** The six half-length expressions of the sheet `number` (from 1), which stays in the outfit
 * folder as `espressioni-<number>.*`. */
export async function expressions(presenter: Presenter, sheet: string, name: string, number: number, cwd: string, tools: Tools = TOOLS): Promise<string> {
  const sheets = presenter.expression_sheets
  if (!(number >= 1 && number <= sheets.length)) throw new PresenterError(`the brand pack has ${sheets.length} expression sheets`)
  return cut(sheet, pypath.join(presenter.folder, name), sheets[number - 1]!, `${EXPRESSION_SHEET}-${number}`, cwd, tools)
}

/** From the ChatGPT sheet (3×2, the figures in the order of `names`, white background) the six
 * figures, cut out with rembg and the model for illustrated characters. The sheet stays in the
 * folder as `<keep>.*`, to redo them. Returns the line it prints, the outfit folder. */
export async function cut(sheet: string, target: string, names: readonly string[], keep: string, cwd: string, tools: Tools = TOOLS): Promise<string> {
  const tmp = mkdtempSync(joinPath(tmpdir(), 'forge-presenter-'))
  try {
    const tiles = joinPath(tmp, 'tiles')
    const cutout = joinPath(tmp, 'cut')
    mkdirSync(tiles)
    const pieces = await split(sheet, tiles, cwd, tools)
    await tools(['uvx', '--python', '3.12', '--from', 'rembg[cpu,cli]', 'rembg', 'p', '-m', 'isnet-anime', tiles, cutout])
    mkdirSync(absolute(cwd, target), { recursive: true })
    for (const [n, figure] of names.entries()) {
      await restoreMarks(joinPath(cutout, `${n}.png`), joinPath(tiles, `${n}.png`), pieces[n]!)
      await tools(['magick', joinPath(cutout, `${n}.png`), '-trim', '+repage', absolute(cwd, target, `${figure}.png`)])
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  const kept = pypath.join(target, `${keep}${suffix(sheet)}`)
  if (pypath.resolve(sheet, cwd) !== pypath.resolve(kept, cwd)) copyFileSync(absolute(cwd, sheet), absolute(cwd, kept))
  return target
}

/** The pieces of one cut-out: per pixel of its tile, the number of its piece of ink (0
 * outside). */
export interface Pieces {
  width: number
  height: number
  data: Int32Array
}

/** How the ink mask of a sheet is made: by default with magick (grey, threshold at INK %,
 * negated), as ReelForge makes it. */
export type Masker = (sheet: string, mask: string, cwd: string, tools: Tools) => Promise<void>

export const MAGICK_MASK: Masker = (sheet, mask, cwd, tools) =>
  tools(['magick', absolute(cwd, sheet), '-colorspace', 'gray', '-threshold', `${INK}%`, '-negate', mask])

/** The six figures of the sheet in `tiles/<n>.png`, each cut along its outline and not along the
 * cell: every piece of ink (8-connected) goes to the cell of its centroid, so the detached marks
 * too; in the cut-out of a figure, the pieces of the others become white. Returns, for each
 * cut-out, its pieces. Stops if a cell stays empty: two figures that touch end up in one. */
export async function split(sheet: string, tiles: string, cwd: string, tools: Tools = TOOLS, masker: Masker = MAGICK_MASK): Promise<Pieces[]> {
  const tmp = mkdtempSync(joinPath(tmpdir(), 'forge-presenter-mask-'))
  let mask: Bytes
  try {
    const file = joinPath(tmp, 'mask.png')
    await masker(sheet, file, cwd, tools)
    mask = await readGrey(file)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  const rgb = await read(absolute(cwd, sheet), 3)
  const { width: w, height: h } = mask
  const ink = mask.data.map((v) => (v > 127 ? 1 : 0))
  const labels = components(ink, w, h)
  let count = 1
  for (const label of labels) if (label >= count) count = label + 1
  const pixels = new Float64Array(count)
  const sumX = new Float64Array(count)
  const sumY = new Float64Array(count)
  for (let i = 0; i < w * h; i++) {
    const label = labels[i]!
    pixels[label] = pixels[label]! + 1
    sumX[label] = sumX[label]! + (i % w)
    sumY[label] = sumY[label]! + Math.floor(i / w)
  }
  const cellOf = new Int32Array(count)
  for (let label = 0; label < count; label++) {
    const n = Math.max(pixels[label]!, 1)
    const cx = sumX[label]! / n
    const cy = sumY[label]! / n
    cellOf[label] = Math.min(floorDivide(cy * 2, h), 1) * 3 + Math.min(floorDivide(cx * 3, w), 2)
  }
  const cells = new Int32Array(w * h)
  for (let i = 0; i < w * h; i++) cells[i] = ink[i] ? cellOf[labels[i]!]! : -1
  const pieces: Pieces[] = []
  for (let n = 0; n < 6; n++) {
    let [ymin, ymax, xmin, xmax] = [Infinity, -Infinity, Infinity, -Infinity]
    const mine = new Uint8Array(w * h)
    const others = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) {
      if (cells[i] === n) {
        mine[i] = 1
        const y = Math.floor(i / w)
        const x = i % w
        ymin = Math.min(ymin, y)
        ymax = Math.max(ymax, y)
        xmin = Math.min(xmin, x)
        xmax = Math.max(xmax, x)
      } else if (cells[i]! >= 0) others[i] = 1
    }
    if (ymin === Infinity) throw new PresenterError(`${pypath.normal(sheet)}: figure ${n + 1} is missing, or touches the next one`)
    const top = Math.max(ymin - MARGIN, 0)
    const bottom = Math.min(ymax + MARGIN + 1, h)
    const left = Math.max(xmin - MARGIN, 0)
    const right = Math.min(xmax + MARGIN + 1, w)
    const around = grown(others, w, FRINGE)
    const tw = right - left
    const th = bottom - top
    const tile = new Uint8Array(tw * th * 3)
    const piece = new Int32Array(tw * th)
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const i = (top + y) * w + left + x
        const white = around[i] && !mine[i]
        for (let b = 0; b < 3; b++) tile[(y * tw + x) * 3 + b] = white ? 255 : rgb.data[i * 3 + b]!
        piece[y * tw + x] = mine[i] ? labels[i]! : 0
      }
    }
    await writePng(joinPath(tiles, `${n}.png`), { width: tw, height: th, channels: 3, data: tile })
    pieces.push({ width: tw, height: th, data: piece })
  }
  return pieces
}

/** numpy's floor_divide of floats (npy_divmod), for a positive divisor. */
export function floorDivide(a: number, b: number): number {
  let mod = a % b
  let div = (a - mod) / b
  if (mod && b < 0 !== mod < 0) {
    mod += b
    div -= 1
  }
  if (!div) return 0
  let floor = Math.floor(div)
  if (div - floor > 0.5) floor += 1
  return floor
}

/** The 8-connected components of the 1s of `mask`, numbered from 1 (0 outside). */
export function components(mask: Uint8Array, w: number, h: number): Int32Array {
  const labels = new Int32Array(w * h)
  let next = 0
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || labels[start]) continue
    labels[start] = ++next
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()!
      const y = Math.floor(i / w)
      const x = i % w
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          const j = ny * w + nx
          if (mask[j] && !labels[j]) {
            labels[j] = next
            stack.push(j)
          }
        }
      }
    }
  }
  return labels
}

/** Puts back the detached marks rembg drops because they are not the character (the light bulb,
 * the hearts, a question mark): every ink piece of the figure that rembg removed almost entirely
 * becomes opaque again, with the colours of the sheet and a pixel of soft edge. */
export async function restoreMarks(cutout: string, tile: string, pieces: Pieces): Promise<void> {
  const rgba = await read(cutout, 4)
  const rgb = await read(tile, 3)
  const n = rgba.width * rgba.height
  const kept = new Uint8Array(n)
  for (let i = 0; i < n; i++) kept[i] = rgba.data[i * 4 + 3]! > 127 ? 1 : 0
  const found = [...new Set(pieces.data.filter((v) => v > 0))].sort((a, b) => a - b)
  for (const piece of found) {
    const mark = new Uint8Array(n)
    let inside = 0
    let keptInside = 0
    for (let i = 0; i < n; i++) {
      if (pieces.data[i] === piece) {
        mark[i] = 1
        inside++
        keptInside += kept[i]!
      }
    }
    if (keptInside / inside >= 0.5) continue
    const around = grown(mark, rgba.width, 1)
    for (let i = 0; i < n; i++) {
      if (mark[i]) {
        for (let b = 0; b < 3; b++) rgba.data[i * 4 + b] = rgb.data[i * 3 + b]!
        rgba.data[i * 4 + 3] = 255
      } else if (around[i] && !kept[i]) {
        const soft = 255 - Math.min(rgb.data[i * 3]!, rgb.data[i * 3 + 1]!, rgb.data[i * 3 + 2]!)
        for (let b = 0; b < 3; b++) rgba.data[i * 4 + b] = rgb.data[i * 3 + b]!
        rgba.data[i * 4 + 3] = Math.max(rgba.data[i * 4 + 3]!, soft)
      }
    }
  }
  await writePng(cutout, rgba)
}

/** The mask (one byte per pixel, `width` wide) grown by `pixels` in the four directions, step by
 * step. */
export function grown(mask: Uint8Array, width: number, pixels: number): Uint8Array {
  let out = mask.slice()
  const height = mask.length / width
  for (let step = 0; step < pixels; step++) {
    const next = out.slice()
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        if (out[i]) continue
        if ((y > 0 && out[i - width]) || (y < height - 1 && out[i + width]) || (x > 0 && out[i - 1]) || (x < width - 1 && out[i + 1])) next[i] = 1
      }
    }
    out = next
  }
  return out
}
