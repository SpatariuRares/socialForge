// ReelForge's tests/test_brand.py: the brand pack, brand.toml in the brand folder. The rendering
// tests (FakeBrandTest, NoMarkTest, FakeBrandBlocksTest: projects, blocks, models, the mark as a
// symbol) and the import of cover.art are out of the port.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as brand from '../../src/project/brand.ts'
import { BrandError } from '../../src/project/brand.ts'
import { FAKE_TOML, read, remove, temporary, writeFakeBrand } from './helpers-b.ts'

const FAKE_BLOCKS = `
[blocks]
folder = "marca/blocchi"

[models]
folder = "marca/modelli"
default = "vetrina"
`

const quiet = (): void => {}

function failure(run: () => unknown): Error {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(BrandError)
    return error as Error
  }
  throw new Error('no BrandError')
}

describe('LoadTest', () => {
  let root: string
  let folder: string
  const load = (): brand.Brand => brand.load(folder, root, quiet)
  const toml = (text: string): void => writeFileSync(join(folder, 'brand.toml'), text)

  beforeEach(() => {
    root = temporary('brand')
    folder = writeFakeBrand(root)
  })
  afterEach(() => remove(root))

  it('test_the_paths_of_the_brand_pack_are_relative_to_the_project', () => {
    const loaded = load()
    expect(loaded.name).toBe('Lanterna')
    expect(loaded.tokens).toBe(join(root, 'marca/colori.css'))
    expect(loaded.fonts.map((font) => font.file)).toEqual([
      join(root, 'marca/font/lanterna-grotesk.woff2'),
      join(root, 'marca/font/lanterna-text.woff2'),
    ])
    expect(loaded.presenter).toBeNull()
    expect(loaded.music).toBeNull()
  })

  it('test_without_brand_toml_the_error_names_the_file', () => {
    rmSync(join(folder, 'brand.toml'))
    expect(failure(load).message).toContain(join(folder, 'brand.toml'))
  })

  it('test_a_missing_field_is_named_in_the_error', () => {
    for (const [line, field] of [
      ['name = "Lanterna"\n', 'identity.name'],
      ['tokens = "marca/colori.css"\n', 'style.tokens'],
      ['family = "Lanterna Text"\n', 'style.fonts.body.family'],
    ] as const) {
      toml(FAKE_TOML.replace(line, ''))
      expect(failure(load).message, field).toContain(field)
    }
  })

  it('test_the_mark_is_optional', () => {
    for (const line of ['', 'mark = ""\n']) {
      toml(FAKE_TOML.replace('mark = "marca/segno.svg"\n', line))
      expect(load().mark).toBeNull()
    }
  })

  it('test_blocks_models_cover_art_and_fact_fields_are_optional', () => {
    const loaded = load()
    expect([loaded.blocks, loaded.models, loaded.default_model, loaded.closing, loaded.art]).toEqual([null, null, null, null, null])
    expect(loaded.facts).toEqual(new Map())
  })

  it('test_the_folders_of_blocks_and_models_are_relative_to_the_project', () => {
    const extra = 'closing = "faro"\n\n[facts]\nplaces = "strings"\npoints = "points"\n'
    toml(FAKE_TOML + FAKE_BLOCKS + extra)
    const loaded = load()
    expect(loaded.blocks).toBe(join(root, 'marca/blocchi'))
    expect(loaded.models).toBe(join(root, 'marca/modelli'))
    expect([loaded.default_model, loaded.closing]).toEqual(['vetrina', 'faro'])
    expect(loaded.facts).toEqual(
      new Map([
        ['places', 'strings'],
        ['points', 'points'],
      ]),
    )
  })

  // The two cover.art cases (a module that does not exist, «json») need the import of the
  // module: out of the port, cover.art is only read as a name.
  it('test_a_wrong_fact_field_cover_art_or_folder_is_named_in_the_error', () => {
    for (const [table, field] of [
      ['[facts]\nplaces = "luoghi"\n', 'facts.places'],
      ['[facts]\nname = "string"\n', 'facts.name'],
      ['[models]\nfolder = 3\n', 'models.folder'],
    ] as const) {
      toml(FAKE_TOML + table)
      expect(failure(load).message, field).toContain(field)
    }
  })

  it('test_a_presenter_role_must_be_one_of_its_poses', () => {
    const presenter = `
[presenter]
folder = "marca/guida"
base_outfit = "base"
poses = ["saluta", "salta"]
expressions = [["ride"]]

[presenter.roles]
greet = "saluta"
celebrate = "vola"
`
    toml(FAKE_TOML + presenter)
    const message = failure(load).message
    expect(message).toContain('presenter.roles.celebrate')
    expect(message).toContain('«vola»')
  })

  /** A brand pack whose presenter lists `poses` as the talking poses of «base». */
  const talking = (poses: string): void =>
    toml(
      FAKE_TOML +
        `
[presenter]
folder = "marca/guida"
base_outfit = "base"
poses = ["saluta", "spiega", "indica"]

[presenter.talking]
base = ${poses}
`,
    )

  it('test_a_presenter_without_talking_poses_has_none', () => {
    talking('["spiega"]')
    toml(read(join(folder, 'brand.toml')).split('[presenter.talking]')[0]!)
    expect(load().presenter!.talking).toEqual(new Map())
  })

  it('test_the_talking_poses_of_an_outfit_with_their_fit_files', () => {
    const outfit = join(root, 'marca/guida/base')
    mkdirSync(outfit, { recursive: true })
    for (const pose of ['spiega', 'indica']) {
      const mouths = { open: { file: `mouths/${pose}/open.png`, x: 1, y: 1, w: 2, h: 1 } }
      writeFileSync(join(outfit, `mouth-fit-${pose}.json`), JSON.stringify({ mouths }))
    }
    talking('["spiega", "indica"]')
    expect(load().presenter!.talking).toEqual(new Map([['base', ['spiega', 'indica']]]))
  })

  it('test_a_talking_pose_must_be_one_of_the_poses', () => {
    talking('["vola"]')
    const message = failure(load).message
    expect(message).toContain('presenter.talking.base is «vola», which is not among presenter.poses')
    expect(message).not.toContain('\n')
  })

  it('test_a_talking_pose_without_its_fit_file_names_the_missing_file', () => {
    talking('["spiega"]')
    const message = failure(load).message
    const missing = join(root, 'marca/guida/base/mouth-fit-spiega.json')
    expect(message).toContain(`presenter.talking.base: «spiega» has no fit file ${missing}`)
    expect(message).not.toContain('\n')
  })

  it('test_a_talking_pose_whose_fit_file_has_no_mouths_stops_the_load', () => {
    // `reelforge eyelids` run before `reelforge mouths` writes a fit file with eyelids only.
    const outfit = join(root, 'marca/guida/base')
    mkdirSync(outfit, { recursive: true })
    const fit = join(outfit, 'mouth-fit-spiega.json')
    talking('["spiega"]')
    for (const content of ['{"pose": "spiega", "eyelids": {"file": "eyelids/spiega.png"}}', 'no']) {
      writeFileSync(fit, content)
      const message = failure(load).message
      expect(message, content).toContain(`presenter.talking.base: «spiega» has no mouths in ${fit}`)
      expect(message, content).toContain('reelforge mouths')
      expect(message, content).not.toContain('\n')
    }
  })

  it('test_talking_poses_are_a_table_of_lists_of_names', () => {
    talking('"spiega"')
    expect(failure(load).message).toContain('presenter.talking.base is a list of names')
  })
})
