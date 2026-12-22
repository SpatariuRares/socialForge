// The synthetic sheets and poses of ReelForge's tests (tests/test_mouths.py, test_eyelids.py,
// test_import_mascot.py), drawn in TypeScript, and a presenter on a temporary folder.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { brand } from '../../../src/project/index.ts'
import { afterEach, beforeEach } from 'vitest'
import { writePng } from '../../../src/reel/presenter/image.ts'
import { CELLS } from '../../../src/reel/presenter/mouths.ts'

export const SKIN: RGB = [236, 196, 168]
export const INK: RGB = [30, 20, 20]
export const HAIR: RGB = [90, 50, 30]
export const BODY: RGB = [60, 90, 160]
type RGB = [number, number, number]

/** The mouths of the sheet, as boxes of the head (fractions of its size). */
export const SHAPES: Record<string, [number, number, number, number]> = {
  neutral: [0.42, 0.71, 0.58, 0.73],
  closed: [0.4, 0.7, 0.6, 0.74],
  small: [0.44, 0.68, 0.56, 0.76],
  open: [0.42, 0.66, 0.58, 0.8],
  wide: [0.36, 0.68, 0.64, 0.78],
  round: [0.45, 0.66, 0.55, 0.8],
  fv: [0.4, 0.69, 0.6, 0.75],
}

/** An RGB image, every pixel white. */
export class Canvas {
  readonly data: Uint8Array
  readonly width: number
  readonly height: number
  constructor(
    width: number,
    height: number,
  ) {
    this.width = width
    this.height = height
    this.data = new Uint8Array(width * height * 3).fill(255)
  }
  paint(where: (y: number, x: number) => boolean, colour: RGB): void {
    for (let r = 0; r < this.height; r++) {
      for (let c = 0; c < this.width; c++) if (where(r, c)) this.data.set(colour, (r * this.width + c) * 3)
    }
  }
  rect(left: number, top: number, right: number, bottom: number, colour: RGB): void {
    this.paint((r, c) => r >= top && r < bottom && c >= left && c < right, colour)
  }
}

/** A round head of `size` pixels at (left, top): skin, hair, two eyes and the mouth `mouth`;
 * with `eyesClosed`, two lines in place of the eyes. */
export function drawHead(canvas: Canvas, left: number, top: number, size: number, mouth: string, eyesClosed = false): void {
  const at = (f: (y: number, x: number) => boolean) => (r: number, c: number) => f((r - top) / size, (c - left) / size)
  const disc = (y: number, x: number, cy: number, cx: number, radius: number): boolean => (y - cy) ** 2 + (x - cx) ** 2 < radius ** 2
  canvas.paint(at((y, x) => disc(y, x, 0.5, 0.5, 0.45)), SKIN)
  canvas.paint(at((y, x) => disc(y, x, 0.5, 0.5, 0.45) && y < 0.25), HAIR)
  canvas.paint(at((y, x) => disc(y, x, 0.42, 0.35, 0.06) || disc(y, x, 0.42, 0.65, 0.06)), INK)
  canvas.paint(at((y, x) => disc(y, x, 0.4, 0.37, 0.02) || disc(y, x, 0.4, 0.67, 0.02)), [255, 255, 255])
  const [x0, y0, x1, y1] = SHAPES[mouth]!
  canvas.paint(at((y, x) => x >= x0 && x < x1 && y >= y0 && y < y1), [150, 30, 40])
  if (mouth === 'fv') canvas.paint(at((y, x) => x >= x0 && x < x1 && y >= y0 && y < y0 + 0.02), [250, 250, 250])
  if (eyesClosed) {
    for (const cx of [0.35, 0.65]) {
      const eye = (y: number, x: number): boolean => (y - 0.42) ** 2 + (x - cx) ** 2 < 0.07 ** 2
      canvas.paint(at(eye), SKIN)
      canvas.paint(at((y, x) => eye(y, x) && Math.abs(y - 0.44) < 0.012), INK)
    }
  }
}

async function save(path: string, canvas: Canvas, alpha?: Uint8Array): Promise<void> {
  mkdirSync(dirname(path), { recursive: true })
  if (!alpha) return writePng(path, { width: canvas.width, height: canvas.height, channels: 3, data: canvas.data })
  const data = new Uint8Array(canvas.width * canvas.height * 4)
  for (let i = 0; i < canvas.width * canvas.height; i++) {
    data.set(canvas.data.subarray(i * 3, i * 3 + 3), i * 4)
    data[i * 4 + 3] = alpha[i]!
  }
  return writePng(path, { width: canvas.width, height: canvas.height, channels: 4, data })
}

/** A white 4×2 sheet of 200-pixel cells, a 150-pixel head per cell in the mouth sheet order,
 * each a little off the centre of its cell; the cell of `empty` stays white. */
export async function writeSheet(path: string, empty?: string): Promise<void> {
  const canvas = new Canvas(800, 400)
  CELLS.forEach((mouth, n) => {
    if (mouth === empty) return
    const nudge = ((n * 3) % 7) - 3
    drawHead(canvas, 200 * (n % 4) + 25 + nudge, 200 * Math.trunc(n / 4) + 25 - nudge, 150, mouth)
  })
  await save(path, canvas)
}

/** A 260×420 pose on a transparent background: a body and, at (90, 40), a 75-pixel head (half
 * the size of the sheet's) with the neutral mouth. */
export async function writePose(path: string): Promise<void> {
  const canvas = new Canvas(260, 420)
  canvas.rect(60, 110, 200, 400, BODY)
  drawHead(canvas, 90, 40, 75, 'neutral')
  const alpha = new Uint8Array(260 * 420)
  for (let i = 0; i < alpha.length; i++) alpha[i] = canvas.data.subarray(i * 3, i * 3 + 3).some((v) => v !== 255) ? 255 : 0
  await save(path, canvas, alpha)
}

/** A white 2×1 sheet of 200-pixel cells: the neutral head, then the same head with its eyes
 * closed, unless `empty`. */
export async function writeEyelidSheet(path: string, empty = false): Promise<void> {
  const canvas = new Canvas(400, 200)
  drawHead(canvas, 25, 25, 150, 'neutral')
  if (!empty) drawHead(canvas, 227, 23, 150, 'neutral', true)
  await save(path, canvas)
}

/** A temporary folder for each test of the describe block, removed after it: call it in the
 * block, read `.path` in the tests. */
export function temporary(): { path: string } {
  const folder = { path: '' }
  beforeEach(() => {
    folder.path = realpathSync(mkdtempSync(join(tmpdir(), 'presenter-test-')))
  })
  afterEach(() => rmSync(folder.path, { recursive: true, force: true }))
  return folder
}

/** A presenter whose outfits are in `folder`. */
export function presenterIn(folder: string, poses: string[] = ['ciao', 'spiega'], talking: Array<[string, string[]]> = []): brand.Presenter {
  return { folder, base_outfit: 'base', poses, expression_sheets: [], roles: new Map(), talking: new Map(talking) }
}

// The mascot of tests/test_import_mascot.py: the pose 60×100, a head (skin) at (15, 10) of
// 30×30, eyes at y 16-21, the mouth window at (24, 30) of 12×6; a body below.
export const VISEMES = ['closed', 'small', 'open', 'wide', 'round', 'fv']
export const WIDTH = 60
export const HEIGHT = 100
export const EYES = [
  [20, 16, 25, 21],
  [35, 16, 40, 21],
] as const
export const MOUTH = { x: 24, y: 30, w: 12, h: 6 }
export const FACES = ['blink', 'happy', 'neutral', 'thinking']
export const FX = ['coffee-ring', 'confetti', 'question', 'sparkle-burst', 'steam']

/** An RGBA image, every pixel transparent black. */
export class Rgba {
  readonly data: Uint8Array
  readonly width: number
  readonly height: number
  constructor(
    width: number,
    height: number,
    fill = 0,
  ) {
    this.width = width
    this.height = height
    this.data = new Uint8Array(width * height * 4).fill(fill)
  }
  rect(left: number, top: number, right: number, bottom: number, colour: [number, number, number, number]): this {
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) this.data.set(colour, (y * this.width + x) * 4)
    return this
  }
}

export async function writeRgba(path: string, image: Rgba): Promise<void> {
  mkdirSync(dirname(path), { recursive: true })
  await writePng(path, { width: image.width, height: image.height, channels: 4, data: image.data })
}

/** The pose, eyes open, or with the eyes closed (skin with a dark line) for its blink frame. */
export function posePixels(blink = false): Rgba {
  const image = new Rgba(WIDTH, HEIGHT)
  image.rect(15, 10, 45, 40, [...SKIN, 255]).rect(15, 10, 45, 15, [...HAIR, 255]).rect(18, 40, 42, 95, [...BODY, 255])
  for (const [left, top, right, bottom] of EYES) {
    if (blink) image.rect(left, bottom - 1, right, bottom, [...INK, 255])
    else image.rect(left, top, right, bottom, [...INK, 255])
  }
  return image
}

/** A mouth patch at the size of the mouth window, a different red per viseme. */
export function mouthPatch(n: number): Rgba {
  return new Rgba(MOUTH.w, MOUTH.h).rect(2, 1, MOUTH.w - 2, MOUTH.h - 1, [120 + 20 * n, 30, 40, 255])
}

/** A Talking Explainer mascot: `explain` talks and blinks, `point` has mouths but no blink frame,
 * `walk` has neither (plain); with `low`, `sit` talks and blinks with a fit score under the
 * floor. */
export async function writeMascot(folder: string, low = false): Promise<void> {
  const talking = ['explain', 'point', ...(low ? ['sit'] : [])]
  for (const pose of ['walk', ...talking]) await writeRgba(join(folder, 'poses', `${pose}.png`), posePixels())
  for (const pose of ['explain', ...(low ? ['sit'] : [])]) await writeRgba(join(folder, 'poses', `${pose}-blink.png`), posePixels(true))
  for (const pose of talking) {
    for (const [n, viseme] of VISEMES.entries()) await writeRgba(join(folder, 'mouths', pose, `${viseme}.png`), mouthPatch(n))
  }
  const mouthFit = Object.fromEntries(talking.map((pose) => [pose, { ...MOUTH, score: pose === 'sit' ? 0.3 : 0.9 }]))
  const blinkFit: Record<string, object> = {
    explain: { score: 0.9, scale: 0.5, x: 15, y: 10, blink: true },
    point: { score: 0.9, scale: 0.5, x: 15, y: 10, blink: false },
    walk: { score: 0.65, scale: 0.2, x: 15, y: 10, blink: false },
  }
  if (low) blinkFit.sit = { score: 0.3, scale: 0.5, x: 15, y: 10, blink: true }
  writeFileSync(join(folder, 'mouth-fit.json'), JSON.stringify(mouthFit))
  writeFileSync(join(folder, 'blink-fit.json'), JSON.stringify(blinkFit))
}

/** The rest of a Talking Explainer mascot: the faces (with the mouth faces), the effect
 * stickers, the manifest, the review images and an original sheet. */
export async function writeExtras(folder: string): Promise<void> {
  for (const [n, face] of [...FACES, 'mouth-open', 'mouth-closed'].entries()) {
    await writeRgba(join(folder, 'faces', `${face}.png`), new Rgba(60, 60).rect(5, 5, 55, 55, [...SKIN, 255]).rect(20 + n, 40, 40, 44, [...INK, 255]))
  }
  for (const [n, sticker] of FX.entries()) await writeRgba(join(folder, 'fx', `${sticker}.png`), new Rgba(8, 8, 40 * n))
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ 'poses/explain': { sheet: 'poses.jpg' } }))
  for (const review of ['_review.png', '_mouth-review.png', '_blink-review.png']) await writeRgba(join(folder, review), new Rgba(4, 4, 200))
  writeFileSync(join(folder, 'poses.jpg'), 'the original pose sheet')
}
