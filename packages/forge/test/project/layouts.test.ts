// ReelForge's tests/test_layouts.py: the layout variants of a block, [layouts.<block>] of
// brand.toml, and [variety] compositions. The check of a slide's layout and of the compositions
// of a carousel (`reelforge check`, the blocks) and the fill are out of the port: what is left is
// how brand.toml declares them and what info reports.
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as brand from '../../src/project/brand.ts'
import { BrandError } from '../../src/project/brand.ts'
import * as brandTexts from '../../src/project/brand-texts.ts'
import { load } from '../../src/project/config.ts'
import * as info from '../../src/project/info.ts'
import { append, handoffProject, read, remove, write, writeConfig } from './helpers-b.ts'

const LAYOUTS = `
[layouts.point]
number = { needs = ["value"] }
hero = { needs = ["image"] }
split = {}
quote = {}
`

let root: string
let brandDir: string

const current = (): brand.Brand => brand.load(brandDir, root, () => {})
const declare = (toml: string): void => append(join(brandDir, 'brand.toml'), toml)
const describeProject = (): info.Described => {
  const config = load(root)
  return info.describe(config, current(), brandTexts.load(config.brand))
}

function setUp(withLayouts: boolean): void {
  root = handoffProject('layouts')
  brandDir = join(root, 'brand')
  if (withLayouts) {
    writeConfig(root, 'en', 'educational', ['carousel', 'reel'])
    declare(LAYOUTS)
  }
}

describe('LayoutsTest', () => {
  beforeEach(() => setUp(true))
  afterEach(() => remove(root))

  it('test_the_brand_pack_layouts_are_read_with_the_contents_they_need', () => {
    expect(current().layouts).toEqual(
      new Map([
        [
          'point',
          new Map([
            ['number', ['value']],
            ['hero', ['image']],
            ['split', []],
            ['quote', []],
          ]),
        ],
      ]),
    )
  })

  it('test_info_lists_the_layouts_for_the_writer', () => {
    expect(describeProject().brand.layouts).toEqual(
      new Map([
        [
          'point',
          new Map([
            ['number', ['value']],
            ['hero', ['image']],
            ['split', []],
            ['quote', []],
          ]),
        ],
      ]),
    )
  })
})

describe('LayoutsDeclarationTest', () => {
  beforeEach(() => setUp(false))
  afterEach(() => remove(root))

  const loadWith = (toml: string): void => {
    const file = join(brandDir, 'brand.toml')
    // A key outside any table goes before the first one.
    const saved = read(file)
    write(file, toml.startsWith('[') ? saved + toml : toml + saved)
    brand.load(brandDir, root, () => {})
  }

  it('test_without_layouts_no_block_has_any', () => {
    expect(current().layouts).toEqual(new Map())
  })

  it('test_a_malformed_declaration_is_refused_with_its_key', () => {
    for (const [toml, key] of [
      ['layouts = "split"\n', 'layouts'],
      ['[layouts]\npoint = ["split"]\n', 'layouts.point'],
      ['[layouts.point]\nsplit = 3\n', 'layouts.point.split'],
      ['[layouts.point]\nsplit = { width = "half" }\n', 'layouts.point.split.width'],
      ['[layouts.point]\nsplit = { needs = "value" }\n', 'layouts.point.split.needs'],
      ['[layouts.point]\n"Big Number" = {}\n', 'layouts.point.Big Number'],
    ] as const) {
      const file = join(brandDir, 'brand.toml')
      const saved = read(file)
      let message: string | null = null
      try {
        loadWith(toml)
      } catch (error) {
        expect(error, toml).toBeInstanceOf(BrandError)
        message = (error as Error).message
      }
      write(file, saved)
      expect(message, toml).toContain(key)
    }
  })
})

describe('VarietyTest', () => {
  beforeEach(() => setUp(true))
  afterEach(() => remove(root))

  it('test_a_wrong_variety_table_stops_with_one_line', () => {
    for (const [toml, message] of [
      ['compositions = 1', 'variety.compositions is a whole number from 2'],
      ['count = 3', 'variety is a table with only compositions'],
    ] as const) {
      const file = join(brandDir, 'brand.toml')
      const original = read(file)
      declare(`\n[variety]\n${toml}\n`)
      expect(current, toml).toThrow(BrandError)
      expect(current, toml).toThrow(message)
      write(file, original)
    }
  })

  it('test_info_names_the_rule', () => {
    declare('\n[variety]\ncompositions = 3\n')
    expect(describeProject().brand.min_compositions).toBe(3n)
  })
})
