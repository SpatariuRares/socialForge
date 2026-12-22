// The mouth fit: the mouth patches of a talking pose cut from its mouth sheet
// (tests/test_mouths.py of ReelForge).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { PresenterError } from '../../../src/reel/presenter/errors.ts'
import { mouths } from '../../../src/reel/presenter/mouths.ts'
import { presenterIn, temporary, writePose, writeSheet } from './helpers.ts'

const tmp = temporary()

async function setUp(): Promise<{ outfit: string; sheet: string }> {
  const outfit = join(tmp.path, 'presentatrice/base')
  mkdirSync(outfit, { recursive: true })
  await writePose(join(outfit, 'spiega.png'))
  return { outfit, sheet: join(tmp.path, 'bocche.png') }
}

async function cut(sheet: string, pose = 'spiega'): Promise<Record<string, any>> {
  await mouths(presenterIn(join(tmp.path, 'presentatrice')), sheet, 'base', pose, tmp.path)
  return JSON.parse(readFileSync(join(tmp.path, `presentatrice/base/mouth-fit-${pose}.json`), 'utf8'))
}

async function stop(call: Promise<unknown>): Promise<string> {
  const error = await call.then(
    () => null,
    (error: unknown) => error,
  )
  expect(error).toBeInstanceOf(PresenterError)
  return (error as Error).message
}

describe('MouthsTest', () => {
  it('test_the_six_mouths_go_over_the_mouth_of_the_pose', async () => {
    const { outfit, sheet } = await setUp()
    await writeSheet(sheet)
    const fit = await cut(sheet)
    expect(Object.keys(fit.mouths)).toEqual(['closed', 'small', 'open', 'wide', 'round', 'fv'])
    // The head of the pose is half the one of the sheet; its mouth is centred at (127.5, 94).
    expect(Math.abs(fit.scale - 0.5)).toBeLessThanOrEqual(0.03)
    for (const patch of Object.values<any>(fit.mouths)) {
      const meta = await sharp(join(outfit, patch.file)).metadata()
      expect(meta.channels).toBe(4)
      expect([meta.width, meta.height]).toEqual([patch.w, patch.h])
      expect(Math.abs(patch.x + patch.w / 2 - 127.5)).toBeLessThanOrEqual(3)
      expect(Math.abs(patch.y + patch.h / 2 - 94)).toBeLessThanOrEqual(3)
      // The patch covers the widest mouth (0.28 of the head) and stays on the face.
      expect(75 * 0.28 <= patch.w && patch.w <= 75 * 0.7).toBe(true)
    }
    expect(fit.mouths.open.file).toBe('mouths/spiega/open.png')
  })

  it('test_the_sheet_stays_in_the_outfit_folder_to_redo_the_cut', async () => {
    const { outfit, sheet } = await setUp()
    await writeSheet(sheet)
    const fit = await cut(sheet)
    expect(fit.sheet).toBe('mouth-sheet-spiega.png')
    const kept = join(outfit, 'mouth-sheet-spiega.png')
    expect(readFileSync(kept).equals(readFileSync(sheet))).toBe(true)
    // Cutting again from the kept sheet gives the same fit.
    expect(await cut(kept)).toEqual(fit)
  })

  it('test_an_unknown_pose_stops', async () => {
    const { sheet } = await setUp()
    await writeSheet(sheet)
    expect(await stop(cut(sheet, 'vola'))).toBe('the brand pack has no pose «vola» (presenter.poses of brand.toml)')
  })

  it('test_a_sheet_with_an_empty_cell_stops_naming_the_layout', async () => {
    const { outfit, sheet } = await setUp()
    await writeSheet(sheet, 'round')
    const message = await stop(cut(sheet))
    expect(message).toContain('cell 6 (round) is empty')
    expect(message).toContain('4×2')
    expect(message).not.toContain('\n')
    expect(existsSync(join(outfit, 'mouth-fit-spiega.json'))).toBe(false)
  })

  it('test_a_sheet_that_is_not_an_image_stops', async () => {
    const { sheet } = await setUp()
    writeFileSync(sheet, "non è un'immagine")
    expect(await stop(cut(sheet))).toBe(`${sheet}: not an image`)
  })
})
