// Cutting the presenter sheets: each figure by its outline, not by its cell
// (tests/test_outfit.py of ReelForge). ReelForge's test needs ImageMagick for the ink mask; here
// the mask of a black-on-white sheet is made in TypeScript (the same mask: black is ink), so the
// test runs without it. The cut-outs themselves (rembg, magick -trim) are not tested, as in
// ReelForge.
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { PresenterError } from '../../../src/reel/presenter/errors.ts'
import { writePng } from '../../../src/reel/presenter/image.ts'
import { split, type Masker } from '../../../src/reel/presenter/outfit.ts'
import { temporary } from './helpers.ts'

const tmp = temporary()

/** The ink of a sheet of pure black and white: white where it is black. */
const mask: Masker = async (sheet, file, cwd) => {
  const { data, info } = await sharp(resolve(cwd, sheet)).greyscale().raw().toBuffer({ resolveWithObject: true })
  await writePng(file, { width: info.width, height: info.height, channels: 1, data: data.map((v) => (v < 240 ? 255 : 0)) })
}

/** A white 300×200 sheet (100×100 cells) with a black rectangle per figure. */
async function sheet(figures: Array<[number, number, number, number]>): Promise<string> {
  const data = new Uint8Array(300 * 200 * 3).fill(255)
  for (const [left, top, right, bottom] of figures) {
    for (let y = top; y < bottom; y++) data.fill(0, (y * 300 + left) * 3, (y * 300 + right) * 3)
  }
  const path = join(tmp.path, 'foglio.png')
  await writePng(path, { width: 300, height: 200, channels: 3, data })
  return path
}

async function dark(path: string): Promise<number> {
  const data = await sharp(path).greyscale().raw().toBuffer()
  return data.filter((v) => v < 128).length
}

describe('SplitTest', () => {
  it('test_a_hand_across_the_cell_line_stays_with_its_figure', async () => {
    const cells = Array.from({ length: 6 }, (_, n) => [20 + 100 * (n % 3), 20 + 100 * Math.trunc(n / 3)] as const)
    const figures: Array<[number, number, number, number]> = cells.map(([x, y]) => [x, y, x + 50, y + 70])
    figures[0] = [20, 20, 115, 30] // a hand reaching into the next cell
    figures.push([80, 140, 90, 150]) // a detached mark, in the fourth cell
    const tiles = join(tmp.path, 'tiles')
    mkdirSync(tiles)
    await split(await sheet(figures), tiles, tmp.path, undefined, mask)
    // The whole hand in the first cutout, and none of it in the second.
    expect(await dark(join(tiles, '0.png'))).toBe(95 * 10)
    expect(await dark(join(tiles, '1.png'))).toBe(50 * 70)
    // The mark stays with the figure of its cell.
    expect(await dark(join(tiles, '3.png'))).toBe(50 * 70 + 10 * 10)
  })

  it('test_an_empty_cell_stops', async () => {
    const figures: Array<[number, number, number, number]> = Array.from({ length: 3 }, (_, n) => [20 + 100 * (n % 3), 20, 70 + 100 * (n % 3), 90])
    const tiles = join(tmp.path, 'tiles')
    mkdirSync(tiles)
    const error = await split(await sheet(figures), tiles, tmp.path, undefined, mask).then(
      () => null,
      (error: unknown) => error,
    )
    expect(error).toBeInstanceOf(PresenterError)
    expect((error as Error).message).toContain('figure 4 is missing')
  })
})

describe('the tools of outfit and expressions', () => {
  it('a missing tool stops with one line naming it', async () => {
    const { TOOLS } = await import('../../../src/reel/presenter/outfit.ts')
    const error = await TOOLS(['forge-presenter-no-such-tool', 'x']).then(
      () => null,
      (error: unknown) => error,
    )
    expect(error).toBeInstanceOf(PresenterError)
    expect((error as Error).message).toBe('forge-presenter-no-such-tool: not found (it is needed to cut the sheets)')
  })
})
