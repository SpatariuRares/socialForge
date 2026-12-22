// The eyelid fit: the eyelid patch of a talking pose cut from its eyelid sheet, written into the
// fit file of the pose next to its mouths (tests/test_eyelids.py of ReelForge).
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { COMMANDS, USAGE } from '../../../src/reel/presenter/cli.ts'
import { PresenterError } from '../../../src/reel/presenter/errors.ts'
import { eyelids } from '../../../src/reel/presenter/eyelids.ts'
import { mouths } from '../../../src/reel/presenter/mouths.ts'
import { presenterIn, temporary, writeEyelidSheet, writePose, writeSheet } from './helpers.ts'

const tmp = temporary()

async function setUp(): Promise<{ outfit: string; sheet: string }> {
  const outfit = join(tmp.path, 'presentatrice/base')
  mkdirSync(outfit, { recursive: true })
  await writePose(join(outfit, 'spiega.png'))
  return { outfit, sheet: join(tmp.path, 'palpebre.png') }
}

const who = () => presenterIn(join(tmp.path, 'presentatrice'))
const fitOf = (pose = 'spiega'): Record<string, any> => JSON.parse(readFileSync(join(tmp.path, `presentatrice/base/mouth-fit-${pose}.json`), 'utf8'))

async function cut(sheet: string, pose = 'spiega'): Promise<Record<string, any>> {
  await eyelids(who(), sheet, 'base', pose, tmp.path)
  return fitOf(pose)
}

async function stop(call: Promise<unknown>): Promise<string> {
  const error = await call.then(
    () => null,
    (error: unknown) => error,
  )
  expect(error).toBeInstanceOf(PresenterError)
  return (error as Error).message
}

describe('EyelidsTest', () => {
  it('test_the_eyelid_patch_goes_over_the_eyes_of_the_pose', async () => {
    const { outfit, sheet } = await setUp()
    await writeEyelidSheet(sheet)
    const patch = (await cut(sheet)).eyelids
    expect(patch.file).toBe('eyelids/spiega.png')
    const meta = await sharp(join(outfit, patch.file)).metadata()
    expect(meta.channels).toBe(4)
    expect([meta.width, meta.height]).toEqual([patch.w, patch.h])
    // The head of the pose is half the one of the sheet, at (90, 40): its eyes are centred at
    // (127.5, 71.5), 0.3 of the head apart.
    expect(Math.abs(patch.scale - 0.5)).toBeLessThanOrEqual(0.03)
    expect(Math.abs(patch.x + patch.w / 2 - 127.5)).toBeLessThanOrEqual(3)
    expect(Math.abs(patch.y + patch.h / 2 - 71.5)).toBeLessThanOrEqual(3)
    expect(75 * 0.42 <= patch.w && patch.w <= 75 * 0.9).toBe(true)
    // Above the mouth, which stays the pose's.
    expect(patch.y + patch.h).toBeLessThan(40 + 0.71 * 75)
  })

  it('test_the_sheet_stays_in_the_outfit_folder_and_the_mouths_stay_in_the_fit', async () => {
    const { outfit, sheet } = await setUp()
    const mouthSheet = join(tmp.path, 'bocche.png')
    await writeSheet(mouthSheet)
    await mouths(who(), mouthSheet, 'base', 'spiega', tmp.path)
    const cutMouths = fitOf()
    await writeEyelidSheet(sheet)
    const fit = await cut(sheet)
    expect(fit.mouths).toEqual(cutMouths.mouths)
    expect(fit.eyelids.sheet).toBe('eyelid-sheet-spiega.png')
    const kept = join(outfit, 'eyelid-sheet-spiega.png')
    expect(readFileSync(kept).equals(readFileSync(sheet))).toBe(true)
    // Cutting the mouths again keeps the eyelids.
    await mouths(who(), mouthSheet, 'base', 'spiega', tmp.path)
    const again = fitOf()
    expect(again.eyelids).toEqual(fit.eyelids)
    // Cutting the eyelids again from the kept sheet gives the same fit.
    expect(await cut(kept)).toEqual(again)
  })

  it('test_an_unknown_pose_stops', async () => {
    const { sheet } = await setUp()
    await writeEyelidSheet(sheet)
    expect(await stop(cut(sheet, 'vola'))).toBe('the brand pack has no pose «vola» (presenter.poses of brand.toml)')
  })

  it('test_a_sheet_without_the_closed_eyes_stops_naming_the_layout', async () => {
    const { outfit, sheet } = await setUp()
    await writeEyelidSheet(sheet, true)
    const message = await stop(cut(sheet))
    expect(message).toContain('cell 2 (blink) is empty')
    expect(message).toContain('2×1')
    expect(message).not.toContain('\n')
    expect(existsSync(join(outfit, 'mouth-fit-spiega.json'))).toBe(false)
  })
})

describe('CommandTest', () => {
  it('test_the_help_of_eyelids_is_the_command_list', () => {
    expect(USAGE).toContain('\n       forge-presenter eyelids <sheet> <outfit> <pose>')
    expect(COMMANDS).toContain('eyelids')
  })
})
