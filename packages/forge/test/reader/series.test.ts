/**
 * ReelForge's tests/test_series.py, the part of the reader test: SeriesFieldTest (series.of) and
 * SeriesPickTest (`variants pick` keeps the series), under the same names. SeriesCommandsTest is
 * about `check` and the Handoff, which stay in the engine.
 */

import { existsSync, readdirSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pyjson } from '../../src/project/index.ts'
import * as series from '../../src/reader/series.ts'
import { guard } from '../../src/reader/choice.ts'
import { ReaderTestError } from '../../src/reader/errors.ts'
import { ReaderProject } from './project.ts'

describe('SeriesFieldTest', () => {
  it('test_absent_is_none_and_a_nonblank_string_is_the_series', () => {
    expect(series.of(pyjson.loads('{"format": "explainer"}') as Map<string, never>)).toBeNull()
    expect(series.of(pyjson.loads('{"series": "Toolbox"}') as Map<string, never>)).toBe('Toolbox')
  })

  it('test_a_blank_or_non_string_series_stops_with_the_reason', () => {
    for (const value of ['""', '"   "', '3', 'null', '["Toolbox"]', '{"name": "Toolbox"}']) {
      const copy = pyjson.loads(`{"series": ${value}}`) as Map<string, never>
      expect(() => series.of(copy), value).toThrow(series.SeriesError)
      expect(() => series.of(copy)).toThrow(/series in copy.json.*leave it out/)
    }
  })
})

describe('SeriesPickTest', () => {
  let t: ReaderProject
  beforeEach(() => {
    t = new ReaderProject()
  })
  afterEach(() => t.cleanup())

  const draft = () => t.json('content/drafts/post/copy.json')
  const tagDraft = (value: string | null) => {
    const copy = draft()
    delete copy.series
    if (value !== null) copy.series = value
    t.write('content/drafts/post/copy.json', JSON.stringify(copy))
  }
  const picked = async (variantSeries: string | null, draftSeries: string | null): Promise<[Record<string, any>, string]> => {
    tagDraft(null)
    t.variant(1, null, variantSeries !== null ? { series: variantSeries } : {})
    await t.readAll({ 1: 9 })
    tagDraft(draftSeries)
    const done = await t.run('variants', 'pick', 'post', '01')
    expect(done.exit, done.stderr).toBe(0)
    return [draft(), done.stdout]
  }
  const checked = (): string | null => {
    const before = process.cwd()
    process.chdir(t.root)
    try {
      guard('post', t.path('content'), t.path('out'), t.config())
      return null
    } catch (error) {
      if (error instanceof ReaderTestError) return error.message
      throw error
    } finally {
      process.chdir(before)
    }
  }

  it('test_the_draft_series_survives_a_variant_without_it', async () => {
    const [copy] = await picked(null, 'Toolbox')
    expect(copy.series).toBe('Toolbox')
    expect(copy.hook).toBe('Variant one hook?')
  })

  it('test_the_draft_series_wins_over_a_different_variant_series', async () => {
    const [copy, printed] = await picked('Myths', 'Toolbox')
    expect(copy.series).toBe('Toolbox')
    expect(printed).toContain('the series «Toolbox» of the draft is kept, not «Myths» of the variant')
  })

  it('test_an_untagged_draft_adopts_the_series_of_the_variant', async () => {
    const [copy] = await picked('Toolbox', null)
    expect(copy.series).toBe('Toolbox')
  })

  it('test_a_draft_with_a_wrong_series_stops_the_pick_and_keeps_its_text', async () => {
    tagDraft(null)
    t.variant(1, null, { series: 'Myths' })
    await t.readAll({ 1: 9 })
    tagDraft('  ')
    const before = t.read('content/drafts/post/copy.json')
    const done = await t.run('variants', 'pick', 'post', '01')
    expect(done.stderr).toContain('series in copy.json')
    expect(done.stderr).toContain('fix it, then pick again')
    expect(t.read('content/drafts/post/copy.json')).toBe(before)
    expect(existsSync(t.path('out/post/variants/choice.json'))).toBe(false)
  })

  it('test_untagged_on_both_sides_stays_untagged', async () => {
    const [copy] = await picked(null, null)
    expect(copy).not.toHaveProperty('series')
  })

  it('test_the_reader_never_sees_the_series_and_relabelling_keeps_the_reading', async () => {
    tagDraft('Toolbox')
    t.variant(1)
    await t.readAll({ 1: 9 })
    const readings = readdirSync(t.path('out/post/variants/readings')).filter((name) => name.startsWith('01.dev.'))
    expect(readings.length).toBe(1)
    expect(t.read(`out/post/variants/readings/${readings[0]}`)).not.toContain('Toolbox')
    t.variant(1, null, { series: 'Myths' })
    const state = await t.checkJson()
    expect(state.to_read).toEqual([])
    const done = await t.run('variants', 'pick', 'post', '01')
    expect(done.exit, done.stderr).toBe(0)
    tagDraft('Another series')
    expect(checked()).toBeNull()
  })

  it('test_a_variant_with_a_blank_series_is_not_read', async () => {
    t.variant(1, null, { series: '' })
    const done = await t.run('variants', 'check', 'post')
    expect(done.stdout + done.stderr).toContain('variant 01: not read, it does not work')
    expect(done.stdout + done.stderr).toContain('series in copy.json')
  })
})
