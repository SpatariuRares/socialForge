// Port of ReelForge 0.16.0 tests/test_preset_override.py: the brand pack override of the Page
// Type Preset, the `[preset]` table of brand.toml, seen through `info --json` and through the
// config error of a field the preset does not have. PresetModelTest (the model of a post without
// `format`, models.py) is left out: the models are ReelForge's.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { loads } from '../../src/project/toml.ts'
import { Project } from './helpers-a.ts'

describe('PresetOverrideTest', () => {
  const project = Project.each()
  let brandFile = ''

  beforeEach(async () => {
    expect((await project.initExample()).exit).toBe(0)
    brandFile = join(project.root, 'brand/brand.toml')
  })

  /** Appends `table`, the body of a [preset] table, to the brand.toml of the project. */
  const override = (table: string): void => writeFileSync(brandFile, readFileSync(brandFile, 'utf8') + '\n[preset]\n' + table)

  const preset = async (): Promise<Record<string, unknown>> => {
    const done = await project.reelforge(['info', '--json'])
    expect(done.exit, done.stderr).toBe(0)
    return JSON.parse(done.stdout).page.preset
  }

  it('test_without_an_override_the_preset_is_the_engine_one', async () => {
    // The educational preset, as the spec of the page types gives it.
    const engine = {
      model: 'explainer',
      post_type: 'explainer',
      formats: ['reel', 'carousel'],
      critiques: ['copywriter', 'substance', 'find-meme', 'director', 'reel-critic'],
      metric: 'saves',
    }
    expect(loads(readFileSync(brandFile, 'utf8')).has('preset')).toBe(false)
    const without = await preset()
    expect(Object.fromEntries(Object.keys(engine).map((key) => [key, without[key]]))).toEqual(engine)
    override('')
    expect(await preset()).toEqual(without)
  })

  it('test_one_overridden_field_changes_and_the_others_keep_the_engine_value', async () => {
    const engine = await preset()
    override('metric = "shares"\n')
    expect(await preset()).toEqual({ ...engine, metric: 'shares' })
  })

  it('test_an_overridden_list_replaces_the_engine_list', async () => {
    override('critiques = ["copywriter", "director"]\n')
    expect((await preset()).critiques).toEqual(['copywriter', 'director'])
  })

  it('test_a_brand_pack_model_is_accepted_as_the_default_model', async () => {
    override('model = "card"\n')
    expect((await preset()).model).toBe('card')
  })

  it('test_an_unknown_field_stops_with_a_config_error_naming_it', async () => {
    override('metric = "shares"\nmetrics = "shares"\n')
    const done = await project.reelforge(['info', '--json'])
    expect(done.exit).not.toBe(0)
    expect(done.stdout).toBe('')
    expect(done.stderr).toBe(
      `${brandFile}: preset.metrics is not a field of the Page Type Preset a brand ` +
        'pack overrides, which are model, formats, critiques, copy_rules, metric\n',
    )
  })

  it('test_the_fields_init_reads_are_unknown_to_the_override', async () => {
    // init resolves the preset before the brand pack exists: overriding them does nothing.
    const pack = readFileSync(brandFile, 'utf8')
    for (const [table, key] of [
      ['description = "Jokes."\n', 'description'],
      ['post_type = "joke"\n', 'post_type'],
    ] as const) {
      writeFileSync(brandFile, pack)
      override(table)
      const done = await project.reelforge(['info', '--json'])
      expect(done.exit, key).not.toBe(0)
      expect(done.stdout).toBe('')
      expect(done.stderr).toBe(
        `${brandFile}: preset.${key} is not a field of the Page Type Preset a ` +
          'brand pack overrides, which are model, formats, critiques, copy_rules, ' +
          'metric\n',
      )
    }
  })

  it('test_a_value_of_the_wrong_kind_stops_with_a_config_error_naming_the_field', async () => {
    const pack = readFileSync(brandFile, 'utf8')
    const formats = 'preset.formats is a list without repeats among reel, carousel, image'
    const wrong: Record<string, string> = {
      'metric = 3\n': 'preset.metric is a non-empty string',
      'critiques = "copywriter"\n': 'preset.critiques is a list of non-empty strings',
      'copy_rules = ["Short.", ""]\n': 'preset.copy_rules is a list of non-empty strings',
      'formats = ["reel", "story"]\n': formats,
      'formats = ["reel", "reel"]\n': formats,
      'formats = []\n': formats,
    }
    for (const [table, reason] of Object.entries(wrong)) {
      writeFileSync(brandFile, pack)
      override(table)
      const done = await project.reelforge(['info', '--json'])
      expect(done.exit, table).not.toBe(0)
      expect(done.stderr).toBe(`${brandFile}: ${reason}\n`)
    }
  })

  it('test_a_preset_that_is_not_a_table_stops_with_a_config_error', async () => {
    const pack = readFileSync(brandFile, 'utf8')
    writeFileSync(brandFile, 'preset = "meme"\n\n' + pack)
    const done = await project.reelforge(['info', '--json'])
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toBe(`${brandFile}: preset is a table of the Page Type Preset fields to override\n`)
  })
})
