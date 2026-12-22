// A Talking Explainer mascot imported as an outfit of the presenter
// (tests/test_import_mascot.py of ReelForge).
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { toml } from '../../../src/project/index.ts'
import { describe, expect, it } from 'vitest'
import { COMMANDS, USAGE } from '../../../src/reel/presenter/cli.ts'
import { PresenterError } from '../../../src/reel/presenter/errors.ts'
import { importMascot } from '../../../src/reel/presenter/import-mascot.ts'
import { FACES, FX, HEIGHT, INK, MOUTH, posePixels, presenterIn, Rgba, SKIN, temporary, VISEMES, WIDTH, writeExtras, writeMascot, writeRgba } from './helpers.ts'

const tmp = temporary()
const LICENSE = fileURLToPath(new URL('../../../licenses/talking-explainer.txt', import.meta.url))

const paths = () => {
  const presenter = join(tmp.path, 'brand', 'presenter')
  return { mascot: join(tmp.path, 'mascot-talking'), presenter, outfit: join(presenter, 'base') }
}

/** Runs the import; its exit code and what it printed (stdout, or the message of a stop). */
async function run(mascot: string, extra: string[] = [], outfit = 'base'): Promise<[number, string]> {
  try {
    return [0, (await importMascot(presenterIn(paths().presenter, ['hello']), mascot, outfit, extra.includes('--force'), tmp.path)) + '\n']
  } catch (error) {
    if (error instanceof PresenterError) return [1, error.message]
    throw error
  }
}

const fit = (pose: string): Record<string, any> => JSON.parse(readFileSync(join(paths().outfit, `mouth-fit-${pose}.json`), 'utf8'))
const values = (out: string): Record<string, any> => toml.loads(out.slice(out.indexOf('\n[presenter]\n'))) as unknown as Record<string, any>
const same = (a: string, b: string): boolean => readFileSync(a).equals(readFileSync(b))

/** Every file and folder under `folder`, relative to it. */
function tree(folder: string, files = false): string[] {
  const found: string[] = []
  const walk = (at: string): void => {
    for (const name of readdirSync(at)) {
      const path = join(at, name)
      const isDir = statSync(path).isDirectory()
      if (!files || !isDir) found.push(relative(folder, path))
      if (isDir) walk(path)
    }
  }
  walk(folder)
  return found.sort()
}

function snapshot(folder: string): Map<string, Buffer> {
  return new Map(tree(folder, true).map((name) => [name, readFileSync(join(folder, name))]))
}

function dropEntry(file: string, pose: string): void {
  const table = JSON.parse(readFileSync(file, 'utf8'))
  delete table[pose]
  writeFileSync(file, JSON.stringify(table))
}

/** The toml table of the plain values Python's tomllib reads (only strings and lists here). */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_, v) => (v instanceof Map ? Object.fromEntries(v) : v)))

describe('ImportMascotTest', () => {
  it('test_the_mascot_becomes_an_outfit_with_its_talking_poses', async () => {
    const { mascot, outfit } = paths()
    await writeMascot(mascot)
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    // Every pose PNG, as it is, under its pose name; no blink frame among the poses.
    for (const pose of ['explain', 'point', 'walk']) expect(same(join(outfit, `${pose}.png`), join(mascot, 'poses', `${pose}.png`))).toBe(true)
    expect(existsSync(join(outfit, 'explain-blink.png'))).toBe(false)
    // The talking and blinking pose: its six mouths, reused as they are, at the source window.
    const found = fit('explain')
    expect(found.pose).toBe('explain')
    expect(found.match).toBe(0.9)
    expect(found.scale).toBe(0.5)
    expect(Object.keys(found.mouths)).toEqual(VISEMES)
    for (const viseme of VISEMES) {
      const box = found.mouths[viseme]
      expect(box).toEqual({ file: `mouths/explain/${viseme}.png`, x: 24, y: 30, w: 12, h: 6 })
      expect(same(join(outfit, box.file), join(mascot, 'mouths', 'explain', `${viseme}.png`))).toBe(true)
    }
    // Its eyelids: the closed eyes of the blink frame, over the eyes and above the mouth.
    const eyelids = found.eyelids
    expect(eyelids.file).toBe('eyelids/explain.png')
    const { data, info } = await sharp(join(outfit, eyelids.file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([eyelids.w, eyelids.h])
    expect(eyelids.x).toBeLessThanOrEqual(20)
    expect(eyelids.x + eyelids.w).toBeGreaterThanOrEqual(40)
    expect(eyelids.y).toBeLessThanOrEqual(16)
    expect(eyelids.y + eyelids.h).toBeGreaterThanOrEqual(21)
    expect(eyelids.y + eyelids.h).toBeLessThanOrEqual(MOUTH.y)
    // The patch shows the closed eye (skin where the open eye was) in its middle.
    const at = ((18 - eyelids.y) * info.width + (22 - eyelids.x)) * 4
    expect([...data.subarray(at, at + 3)]).toEqual(SKIN)
    expect(data[at + 3]).toBeGreaterThan(200)
    // The poses without a blink frame or without mouths stay plain: no fit file, no patches.
    for (const pose of ['point', 'walk']) {
      expect(existsSync(join(outfit, `mouth-fit-${pose}.json`)), pose).toBe(false)
      expect(existsSync(join(outfit, 'mouths', pose)), pose).toBe(false)
    }
    expect(existsSync(join(outfit, 'eyelids', 'point.png'))).toBe(false)
    // The summary: what talks and blinks, what stayed plain and why, the values to paste.
    expect(out).toContain('talking: explain (mouths and eyelids)')
    expect(out).toContain('plain: point (no blink frame)')
    expect(out).toContain('plain: walk (no mouths)')
    const pasted = plain(values(out)) as any
    expect(pasted.presenter.poses).toEqual(['explain', 'point', 'walk'])
    expect(pasted.presenter.talking).toEqual({ base: ['explain'] })
  })

  it('test_without_faces_the_head_is_the_pose_size_times_the_scale', async () => {
    const { mascot } = paths()
    await writeMascot(mascot)
    // A change of the blink frame right of the head, off the pose: not an eyelid.
    await writeRgba(join(mascot, 'poses', 'explain-blink.png'), posePixels(true).rect(50, 18, 56, 21, [...INK, 255]))
    expect(existsSync(join(mascot, 'faces'))).toBe(false)
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    // The pose (60×100) times the scale 0.5 of blink-fit.json, at its x, y.
    expect(fit('explain').head).toEqual({ x: 15, y: 10, w: 30, h: 50 })
    const eyelids = fit('explain').eyelids
    expect(eyelids.x + eyelids.w).toBeLessThanOrEqual(45)
  })

  it('test_with_faces_the_head_is_the_face_size_times_the_scale', async () => {
    const { mascot } = paths()
    await writeMascot(mascot)
    await writeExtras(mascot)
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    // The faces are 60×60, times the scale 0.5.
    expect(fit('explain').head).toEqual({ x: 15, y: 10, w: 30, h: 30 })
  })

  it('test_a_mouth_patch_the_size_of_the_pose_is_cut_to_its_box', async () => {
    const { mascot, outfit } = paths()
    await writeMascot(mascot)
    await writeRgba(join(mascot, 'mouths', 'explain', 'open.png'), new Rgba(WIDTH, HEIGHT).rect(26, 31, 34, 35, [200, 30, 40, 255]))
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    const box = fit('explain').mouths.open
    expect(box).toEqual({ file: 'mouths/explain/open.png', x: 26, y: 31, w: 8, h: 4 })
    const meta = await sharp(join(outfit, box.file)).metadata()
    expect([meta.width, meta.height]).toEqual([8, 4])
  })

  it('test_an_existing_outfit_stops_the_import_unless_forced', async () => {
    const { mascot, outfit } = paths()
    await writeMascot(mascot)
    mkdirSync(outfit, { recursive: true })
    writeFileSync(join(outfit, 'explain.png'), 'approved')
    let [code, out] = await run(mascot)
    expect(code).toBe(1)
    expect(out).toBe(`outfit «base» already exists (${outfit}): add --force to import over it`)
    expect(readFileSync(join(outfit, 'explain.png'), 'utf8')).toBe('approved')
    ;[code, out] = await run(mascot, ['--force'])
    expect(code, out).toBe(0)
    expect(existsSync(join(outfit, 'mouth-fit-explain.json'))).toBe(true)
  })

  it('test_a_stop_midway_writes_nothing_and_a_rerun_imports', async () => {
    const { mascot, presenter, outfit } = paths()
    await writeMascot(mascot)
    await writeExtras(mascot)
    // A blink frame of another size: the import stops at the eyelids of `explain`.
    await writeRgba(join(mascot, 'poses', 'explain-blink.png'), new Rgba(10, 10))
    let [code, out] = await run(mascot)
    expect(code).toBe(1)
    expect(out).toContain('not the size of its pose')
    expect(existsSync(join(tmp.path, 'brand'))).toBe(false)
    // With the presenter folder already there, it stays as it was: empty.
    mkdirSync(presenter, { recursive: true })
    ;[code, out] = await run(mascot)
    expect(code).toBe(1)
    expect(readdirSync(presenter)).toEqual([])
    expect(readdirSync(join(tmp.path, 'brand'))).toEqual(['presenter'])
    // Fixed, the same command imports: nothing of the stop is in the way.
    await writeRgba(join(mascot, 'poses', 'explain-blink.png'), posePixels(true))
    ;[code, out] = await run(mascot)
    expect(code, out).toBe(0)
    expect(existsSync(join(outfit, 'mouth-fit-explain.json'))).toBe(true)
  })

  it('test_a_forced_import_that_stops_keeps_the_earlier_one', async () => {
    const { mascot, presenter } = paths()
    await writeMascot(mascot)
    let [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    const before = snapshot(presenter)
    // A redrawn `explain` (copied before the stop) and a blink frame of another size.
    await writeRgba(join(mascot, 'poses', 'explain.png'), posePixels(true))
    await writeRgba(join(mascot, 'poses', 'explain-blink.png'), new Rgba(10, 10))
    ;[code, out] = await run(mascot, ['--force'])
    expect(code).toBe(1)
    expect(snapshot(presenter)).toEqual(before)
  })

  it('test_a_forced_import_leaves_exactly_the_new_import', async () => {
    const { mascot, presenter, outfit } = paths()
    await writeMascot(mascot)
    await writeExtras(mascot)
    let [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    writeFileSync(join(outfit, 'stale.png'), 'left by hand')
    // The new mascot: `explain` without its blink frame (plain), no faces, no review images.
    const newer = join(tmp.path, 'newer')
    await writeMascot(newer)
    unlinkSync(join(newer, 'poses', 'explain-blink.png'))
    ;[code, out] = await run(newer, ['--force'])
    expect(code, out).toBe(0)
    expect(out).toContain('plain: explain (no blink frame)')
    expect(tree(outfit)).toEqual(['LICENSE-talking-explainer.txt', 'explain.png', 'point.png', 'walk.png'])
    expect(tree(join(presenter, 'base-source'))).toEqual(['LICENSE-talking-explainer.txt', 'blink-fit.json', 'mouth-fit.json', 'poses'])
  })

  it('test_a_missing_source_file_stops_with_one_line_naming_it', async () => {
    const { mascot, presenter } = paths()
    const cases: Record<string, [() => void, string]> = {
      'pose PNG': [() => unlinkSync(join(mascot, 'poses', 'point.png')), 'no pose PNG poses/point.png'],
      'mouth patch': [() => unlinkSync(join(mascot, 'mouths', 'explain', 'wide.png')), 'no mouth patch mouths/explain/wide.png'],
      'mouth fit entry': [() => dropEntry(join(mascot, 'mouth-fit.json'), 'point'), 'mouth-fit.json has no entry for point'],
      'blink fit entry': [() => dropEntry(join(mascot, 'blink-fit.json'), 'explain'), 'blink-fit.json has no entry for explain'],
    }
    for (const [name, [remove, message]] of Object.entries(cases)) {
      await writeMascot(mascot)
      remove()
      const [code, out] = await run(mascot, [], name.replaceAll(' ', '-'))
      expect(code, name).toBe(1)
      expect(out, name).toBe(`${mascot}: ${message}`)
      expect(existsSync(join(presenter, name.replaceAll(' ', '-'))), name).toBe(false)
    }
  })

  it('test_a_pose_with_a_low_fit_score_is_reported_and_imported_plain', async () => {
    const { mascot, outfit } = paths()
    await writeMascot(mascot, true)
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    expect(out).toContain('plain: sit (fit score 0.3 under 0.5)')
    expect(existsSync(join(outfit, 'sit.png'))).toBe(true)
    expect(existsSync(join(outfit, 'mouth-fit-sit.json'))).toBe(false)
    const pasted = plain(values(out)) as any
    expect(pasted.presenter.poses).toContain('sit')
    expect(pasted.presenter.talking).toEqual({ base: ['explain'] })
  })

  it('test_the_faces_become_expressions_of_the_outfit', async () => {
    const { mascot, outfit } = paths()
    await writeMascot(mascot)
    await writeExtras(mascot)
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    // One PNG per face, as it is, under its name; the mouth faces left out.
    for (const face of FACES) expect(same(join(outfit, `${face}.png`), join(mascot, 'faces', `${face}.png`))).toBe(true)
    for (const mouth of ['mouth-open', 'mouth-closed']) expect(existsSync(join(outfit, `${mouth}.png`)), mouth).toBe(false)
    expect(out).toContain('expressions: blink, happy, neutral, thinking')
    expect((plain(values(out)) as any).presenter.expressions).toEqual([FACES])
  })

  it('test_the_effect_stickers_go_beside_the_presenter', async () => {
    const { mascot, outfit } = paths()
    await writeMascot(mascot)
    await writeExtras(mascot)
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    const fx = join(tmp.path, 'brand', 'fx')
    expect(readdirSync(fx).filter((name) => name.endsWith('.png')).map((name) => name.slice(0, -4)).sort()).toEqual(FX)
    for (const sticker of FX) {
      expect(same(join(fx, `${sticker}.png`), join(mascot, 'fx', `${sticker}.png`))).toBe(true)
      expect(existsSync(join(outfit, `${sticker}.png`)), sticker).toBe(false)
    }
    expect(out).toContain(`fx: ${FX.join(', ')} in ${fx}`)
  })

  it('test_the_sources_and_the_mit_notice_are_kept_beside_the_outfit', async () => {
    const { mascot, presenter, outfit } = paths()
    await writeMascot(mascot)
    await writeExtras(mascot)
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    const sources = join(presenter, 'base-source')
    // The original sheet, the manifest, the fit files, the review images and the blink frames,
    // as they are, under the names the fit files give.
    const kept = ['poses.jpg', 'manifest.json', 'mouth-fit.json', 'blink-fit.json', '_review.png', '_mouth-review.png', '_blink-review.png', 'poses/explain-blink.png']
    for (const name of kept) expect(same(join(sources, name), join(mascot, name)), name).toBe(true)
    // The `sheet` fields resolve from the fit file's own folder to the kept sources.
    const found = fit('explain')
    expect(same(join(outfit, found.sheet), join(mascot, 'mouth-fit.json'))).toBe(true)
    expect(same(join(outfit, found.eyelids.sheet), join(mascot, 'poses', 'explain-blink.png'))).toBe(true)
    expect(out).toContain(`sources: ${sources}`)
  })

  it('test_the_full_talking_explainer_notice_goes_with_every_imported_folder', async () => {
    const { mascot, presenter, outfit } = paths()
    await writeMascot(mascot)
    await writeExtras(mascot)
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    // The whole license text the package ships, with its exceptions (the demo artwork is not
    // MIT), beside the sources, in the outfit and with the effect stickers.
    const shipped = readFileSync(LICENSE, 'utf8')
    expect(shipped).toContain('Exceptions')
    for (const folder of [join(presenter, 'base-source'), outfit, join(tmp.path, 'brand', 'fx')]) {
      expect(readFileSync(join(folder, 'LICENSE-talking-explainer.txt'), 'utf8'), folder).toBe(shipped)
    }
  })

  it('test_a_mascot_without_faces_or_fx_still_imports_and_says_so', async () => {
    const { mascot, presenter, outfit } = paths()
    await writeMascot(mascot)
    const [code, out] = await run(mascot)
    expect(code, out).toBe(0)
    expect(existsSync(join(outfit, 'mouth-fit-explain.json'))).toBe(true)
    expect(out).toContain('expressions: none (the mascot has no faces/)')
    expect(out).toContain('fx: none (the mascot has no fx/)')
    expect(existsSync(join(tmp.path, 'brand', 'fx'))).toBe(false)
    expect((plain(values(out)) as any).presenter).not.toHaveProperty('expressions')
    expect(existsSync(join(presenter, 'base-source', 'LICENSE-talking-explainer.txt'))).toBe(true)
  })
})

describe('HelpTest', () => {
  it('test_the_help_lists_import_mascot', () => {
    expect(USAGE).toContain('\n       forge-presenter import-mascot <mascot folder> <outfit> [--force]')
    expect(COMMANDS).toContain('import-mascot')
  })
})
