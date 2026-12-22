/**
 * The unit tests of ReelForge's tests/test_reader_test.py, under the same names, with simulated
 * reader answers: no model is ever called. `reelforge check post` and `reelforge render post`
 * belong to the engine: where a test ran them, it calls guard(), the block of both.
 */

import { existsSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { guard } from '../../src/reader/choice.ts'
import { ReaderTestError } from '../../src/reader/errors.ts'
import { unzip } from '../reader/unzip.ts'
import { answer, CONFIG, copyOf, READER_TEST, ReaderProject, scoresFor } from '../reader/project.ts'

let t: ReaderProject
beforeEach(() => {
  t = new ReaderProject()
})
afterEach(() => t.cleanup())

const NAMES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']

/** guard() as `reelforge check post` runs it: the message it stops with, or null. */
function checked(): string | null {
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

describe('ReaderTestTest', () => {
  it('test_ten_variants_ten_isolated_requests_and_no_render', async () => {
    for (let n = 1; n <= 10; n++) t.variant(n)
    const state = await t.checkJson()
    expect(state.to_read.length).toBe(10)
    const prompts = state.to_read.map((item: any) => t.read(item.prompt.slice(t.root.length + 1)))
    expect(new Set(prompts).size).toBe(10)
    prompts.forEach((text: string, i: number) => {
      expect(text).toContain(`Variant ${NAMES[i]} hook?`)
      for (let other = 0; other < 10; other++) if (other !== i) expect(text).not.toContain(`Variant ${NAMES[other]} hook?`)
      expect(text).toContain('A senior developer who reads on the train.')
    })
    expect(existsSync(t.path('out/post/carousel'))).toBe(false)
    expect(state.settings.profiles[0].threshold).toBe(8)
  })

  it('test_the_effective_settings_come_before_the_agents', async () => {
    t.variant(1)
    const done = await t.run('variants', 'check', 'post')
    expect(done.exit).toBe(0)
    expect(done.stdout).toContain('variants 10, language en')
    expect(done.stdout).toContain('profile dev: clear, useful, new, concrete, worth saving; 0 to 2 in steps of 0.5; sum > 8 (dev.md)')
    expect(done.stdout).toContain('1 variants written of the 10 asked')
  })

  it('test_the_reader_sees_the_visible_text_only', async () => {
    const folder = t.variant(1, null, { caption: 'Saving monthly. CAPTION-ONLY detail\n\nMore.' })
    const copy = t.json(`${folder}/copy.json`)
    copy.slides[1].bubble = 'Wait, 3% a year?'
    copy.slides[1].layout = 'split'
    t.write(`${folder}/copy.json`, JSON.stringify(copy))
    t.write('brand/brand.toml', t.read('brand/brand.toml') + '\n[layouts.point]\nsplit = {}\n')
    const state = await t.checkJson()
    expect(state.to_read[0].variant).toBe('01')
    const reader = t.json(`${folder}/reader.json`)
    const text = JSON.stringify(reader)
    expect(text).not.toContain('CAPTION-ONLY')
    expect(text).not.toContain('split')
    expect(text).not.toContain('pose')
    expect(reader.slides[1].bubble).toBe('Wait, 3% a year?')
    expect(reader.hook).toBe('Variant one hook?')
    expect(reader.slides.length).toBe(3)
    const request = t.read(`${folder}/dev.md`)
    expect(request).not.toContain('CAPTION-ONLY')
    expect(request).not.toContain('threshold')
    expect(request).not.toContain('> 8')
  })

  it('test_broken_variants_and_exact_duplicates_are_not_read', async () => {
    t.variant(1)
    t.variant(2, null, { slides: [] })
    t.write('out/post/variants/03/copy.json', t.read(`${t.variant(1)}/copy.json`))
    const state = await t.checkJson()
    expect(state.to_read.map((item: any) => item.variant)).toEqual(['01'])
    const byId = Object.fromEntries(state.variants.map((item: any) => [item.id, item]))
    expect(byId['02'].usable).toBe(false)
    expect(byId['02'].problems.length).toBeGreaterThan(0)
    expect(byId['03'].duplicate_of).toBe('01')
    expect(existsSync(t.path('out/post/variants/02/reader.json'))).toBe(false)
  })

  it('test_only_the_scores_above_the_threshold_are_finalists_and_in_the_zip', async () => {
    for (const n of [1, 2, 3]) t.variant(n)
    await t.readAll({ 1: 8, 2: 8.5, 3: 9 })
    let done = await t.run('variants', 'rank', 'post', '--json')
    expect(done.exit, done.stderr).toBe(0)
    const ranked = JSON.parse(done.stdout)
    expect(ranked.finalists.map((f: any) => [f.id, f.score])).toEqual([
      ['03', 9],
      ['02', 8.5],
    ])
    expect(ranked.finalists[0].readings.dev.doubt).toBe('Which bank?')
    expect(ranked.simulated).toContain('not feedback from real people')
    expect(unzip(ranked.zip).map((member) => member.name).sort()).toEqual(['02/copy.json', '02/reading-dev.json', '03/copy.json', '03/reading-dev.json'])
    done = await t.run('variants', 'rank', 'post')
    expect(done.stdout).toContain('03  9  (dev 9)  «Variant three hook?»')
    expect(done.stdout).toContain('dev understood: It says to save every month.')
    expect(done.stdout).toContain('dev doubt (slide 2): Which bank?')
  })

  it('test_no_finalist_stops_before_the_render_with_the_recurring_problems', async () => {
    for (const n of [1, 2]) t.variant(n)
    await t.readAll({ 1: 8, 2: 6 })
    const done = await t.run('variants', 'rank', 'post')
    expect(done.exit).toBe(1)
    expect(done.stdout).toContain('no variant above the threshold of every profile, of 2 read')
    expect(done.stdout).toContain('the threshold stays')
    expect(done.stdout).toContain('dev, slide 2, 2 doubts:')
    expect(done.stdout).toContain('worth saving 0')
    expect(existsSync(t.path('out/post/variants/finalists.zip'))).toBe(false)
  })

  it('test_one_finalist_is_never_picked_and_ties_keep_the_id_order', async () => {
    for (const n of [1, 2, 3]) t.variant(n)
    await t.readAll({ 1: 9, 2: 6, 3: 9 })
    const drafts = t.read('content/drafts/post/copy.json')
    const done = await t.run('variants', 'rank', 'post', '--json')
    expect(JSON.parse(done.stdout).finalists.map((f: any) => f.id)).toEqual(['01', '03'])
    expect(existsSync(t.path('out/post/variants/choice.json'))).toBe(false)
    expect(t.read('content/drafts/post/copy.json')).toBe(drafts)
  })

  it('test_a_failed_reading_leaves_the_others_and_only_it_is_read_again', async () => {
    for (let n = 1; n <= 10; n++) t.variant(n)
    await t.readAll(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, 9])))
    let done = await t.record('10', 'dev', answer(9, undefined, { doubt_slide: 9 }))
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toContain('doubt_slide')
    const outOfScale = JSON.stringify({ story: 'x', scores: { ...scoresFor(9), clear: 2.25 }, doubt: 'y', doubt_slide: 1 })
    done = await t.record('10', 'dev', outOfScale)
    expect(done.stderr).toContain('outside 0 to 2 in steps of 0.5')
    const missing: Record<string, number> = { ...scoresFor(9) }
    delete missing.new
    done = await t.record('10', 'dev', answer(9, undefined, { scores: missing }))
    expect(done.stderr).toContain('the score of «new» is missing')
    done = await t.run('variants', 'rank', 'post')
    expect(done.stderr).toContain('incomplete, readings missing: 10 by dev')
    const state = await t.checkJson()
    expect(state.to_read.map((i: any) => [i.variant, i.profile])).toEqual([['10', 'dev']])
    done = await t.record('10', 'dev', '```json\n' + answer(9) + '\n```')
    expect(done.exit, done.stderr).toBe(0)
    done = await t.run('variants', 'rank', 'post')
    expect(done.exit, done.stderr).toBe(0)
  })

  it('test_the_pick_waits_for_the_author_and_an_image_change_needs_no_new_reading', async () => {
    for (const name of ['a.png', 'b.png']) writeFileSync(t.path(`content/drafts/post/${name}`), Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'))
    for (let n = 1; n <= 4; n++) {
      const folder = t.variant(n)
      const copy = t.json(`${folder}/copy.json`)
      copy.slides[2] = { kind: 'image', image: 'a.png', title: 'Look', tag: 'See' }
      t.write(`${folder}/copy.json`, JSON.stringify(copy))
    }
    await t.readAll({ 1: 9, 2: 9, 3: 9, 4: 9.5 })
    const done = await t.run('variants', 'pick', 'post', 'la 04')
    expect(done.exit, done.stderr).toBe(0)
    const picked = t.json('content/drafts/post/copy.json')
    expect(picked.hook).toBe('Variant four hook?')
    expect(existsSync(t.path('out/post/variants/replaced/01.json'))).toBe(true)
    expect(checked()).toBeNull()
    picked.slides[2].image = 'b.png'
    t.write('content/drafts/post/copy.json', JSON.stringify(picked))
    expect(checked()).toBeNull()
    picked.hook = 'A longer hook that explains more?'
    t.write('content/drafts/post/copy.json', JSON.stringify(picked))
    const stop = checked()
    expect(stop).toContain('is not the variant 04 the readers read')
    expect(stop).toContain('+  "hook": "A longer hook that explains more?"')
  })

  it('test_a_variant_changed_after_the_reading_is_read_again_alone', async () => {
    for (const n of [1, 2]) t.variant(n)
    await t.readAll({ 1: 9, 2: 9 })
    t.variant(2, 'A new angle?')
    const state = await t.checkJson()
    expect(state.to_read.map((i: any) => [i.variant, i.profile])).toEqual([['02', 'dev']])
    const readings = readdirSync(t.path('out/post/variants/readings')).filter((name) => name.startsWith('02.dev.'))
    expect(readings.length).toBe(1)
    expect(t.json(`out/post/variants/readings/${readings[0]}`).read.hook).toBe('Variant two hook?')
  })

  it('test_a_changed_profile_makes_the_old_scores_not_comparable', async () => {
    t.variant(1)
    await t.readAll({ 1: 9 })
    t.write('readers/dev.md', 'A senior developer who hates jargon.')
    const state = await t.checkJson()
    expect(state.to_read.map((i: any) => [i.variant, i.profile])).toEqual([['01', 'dev']])
  })

  it('test_two_profiles_a_finalist_passes_both_and_ranks_by_the_lowest', async () => {
    unlinkSync(t.path('out/post/brief.md'))
    for (const n of [1, 2, 3]) t.variant(n)
    await t.readAll({ 1: 10, 2: 9, 3: 10 })
    await t.readAll({ 1: 3, 2: 4, 3: 2 }, 'junior')
    let done = await t.run('variants', 'rank', 'post', '--json')
    const finalists = JSON.parse(done.stdout).finalists
    expect(finalists.map((f: any) => f.id)).toEqual(['02', '01'])
    expect(finalists[0].scores).toEqual({ dev: 9, junior: 4 })
    expect(finalists[0].score).toBe(0.9)
    expect(finalists[1].score).toBe(0.75)
    done = await t.run('variants', 'rank', 'post')
    expect(done.stdout).toContain('02  lowest 90%  (dev 9, junior 4)')
  })

  it('test_the_brief_picks_the_second_profile_with_its_own_grid', async () => {
    t.onlyDev({ profiles: ['junior'], variants: 3 })
    for (const n of [1, 2, 3]) t.variant(n)
    const state = await t.checkJson()
    expect(state.settings.variants).toBe(3)
    expect(state.settings.profiles.map((p: any) => [p.name, p.criteria, p.threshold])).toEqual([['junior', ['clear', 'doable'], 2]])
    await t.readAll({ 1: 4, 2: 3, 3: 2 }, 'junior')
    const done = await t.run('variants', 'rank', 'post', '--json')
    expect(JSON.parse(done.stdout).finalists.map((f: any) => f.id)).toEqual(['01', '02'])
  })

  it('test_the_brief_cannot_name_an_unknown_profile', async () => {
    t.onlyDev({ profiles: ['nobody'] })
    const done = await t.run('variants', 'check', 'post')
    expect(done.stderr).toContain('the profile «nobody» is not in [reader_test.profiles]')
  })

  it('test_the_pick_never_touches_an_approved_post', async () => {
    t.variant(1)
    await t.readAll({ 1: 9 })
    renameSync(t.path('content/drafts/post'), t.path('content/approved/post'))
    const before = t.read('content/approved/post/copy.json')
    const done = await t.run('variants', 'pick', 'post', '01')
    expect(done.stderr).toContain('post is already approved')
    expect(t.read('content/approved/post/copy.json')).toBe(before)
  })

  it('test_pick_prune_removes_the_discarded_variants_and_the_archives_only', async () => {
    t.write('content/drafts/other/copy.json', JSON.stringify(copyOf()))
    t.write('out/other/variants/01/copy.json', '{}')
    for (const n of [1, 2, 3]) t.variant(n)
    await t.readAll({ 1: 9, 2: 9.5, 3: 6 })
    const done = await t.run('variants', 'pick', 'post', '02', '--prune')
    expect(done.exit, done.stderr).toBe(0)
    const variants = t.path('out/post/variants')
    const dirs = readdirSync(variants, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
    expect(dirs).toEqual(['02', 'readings', 'replaced'])
    expect(readdirSync(join(variants, 'readings')).map((name) => name.split('.')[0])).toEqual(['02'])
    expect(existsSync(join(variants, 'finalists.zip'))).toBe(false)
    expect(existsSync(join(variants, 'ranking.json'))).toBe(false)
    expect(existsSync(t.path('out/other/variants/01/copy.json'))).toBe(true)
  })

  it('test_a_project_without_the_option_keeps_its_flow', async () => {
    t.write('reelforge.toml', CONFIG)
    const done = await t.run('variants', 'check', 'post')
    expect(done.stderr).toContain('the project has no reader test')
    expect(checked()).toBeNull()
  })

  it('test_the_settings_are_checked_when_the_project_loads', async () => {
    const original = CONFIG + READER_TEST
    const cases: Array<[string, string, string]> = [
      ['threshold = 8\n', 'threshold = "high"\n', 'reader_test.threshold is a number'],
      ['variants = 10\n', 'variants = 0\n', 'reader_test.variants is a whole number'],
      ['step = 0.5 }', 'step = 0.3 }', 'the steps go from min to max exactly'],
    ]
    for (const [old, replacement, message] of cases) {
      t.write('reelforge.toml', original.replace(old, replacement))
      const done = await t.run('variants', 'check', 'post')
      expect(done.stderr, message).toContain(message)
    }
    // `reelforge info` is packages/project's forge-project: any command reads the settings.
    t.write('reelforge.toml', original + '\n[reader_test.extra]\n')
    const done = await t.run('variants', 'check', 'post')
    expect(done.stderr).toContain('reader_test.extra is not a key of reader_test')
  })

  it('test_record_reads_the_answer_from_stdin', async () => {
    t.variant(1)
    const { cli } = await import('./helpers.ts')
    const done = await cli(['variants', 'record', 'post', '01', 'dev', '-'], t.root, answer(9))
    expect(done.exit, done.stderr).toBe(0)
  })
})

describe('SeveralReadingsTest', () => {
  const recordOpinion = (variant: string, text: string) => t.record(variant, 'dev', text, '--opinion')

  it('test_two_readings_are_asked_and_their_mean_ranks', async () => {
    t.onlyDev({ readings: 2, aggregate: 'mean' })
    t.variant(5)
    await t.readAll({ 5: 8 })
    let state = await t.checkJson()
    expect(state.to_read.map((i: any) => [i.variant, i.profile, i.missing])).toEqual([['05', 'dev', 1]])
    expect(state.settings.profiles[0].readings).toBe(2)
    let done = await t.run('variants', 'check', 'post')
    expect(done.stdout).toContain('variant 05: to read by dev (1 of 2 readings missing)')
    done = await t.run('variants', 'rank', 'post')
    expect(done.stderr).toContain('incomplete, readings missing: 05 by dev')
    await t.readAll({ 5: 8.5 })
    const files = readdirSync(t.path('out/post/variants/readings')).sort()
    expect(files.length).toBe(2)
    expect(files.some((name) => name.endsWith('.r2.json'))).toBe(true)
    done = await t.run('variants', 'rank', 'post', '--json')
    expect(done.exit, done.stderr).toBe(0)
    const ranked = JSON.parse(done.stdout)
    expect(ranked.finalists.map((f: any) => f.id)).toEqual(['05'])
    expect(ranked.finalists[0].score).toBe(8.25)
    expect(ranked.finalists[0].every_reading.dev.map((r: any) => r.score)).toEqual([8, 8.5])
    expect(ranked.finalists[0].readings.dev.scores).toEqual(scoresFor(8))
    state = await t.checkJson()
    expect(state.to_read).toEqual([])
  })

  it('test_each_aggregate_gives_its_score', async () => {
    const expected: Record<string, number> = { first: 9, mean: 8.5, median: 9, min: 7.5 }
    for (const [aggregate, score] of Object.entries(expected)) {
      const readings = t.path('out/post/variants/readings')
      if (existsSync(readings)) for (const file of readdirSync(readings)) unlinkSync(join(readings, file))
      t.onlyDev({ readings: 3, aggregate, threshold: 5 })
      t.variant(1)
      await t.readAll({ 1: 9 })
      await t.readAll({ 1: 7.5 })
      await t.readAll({ 1: 9 })
      const done = await t.run('variants', 'rank', 'post', '--json')
      expect(done.exit, done.stderr).toBe(0)
      expect(JSON.parse(done.stdout).finalists[0].score, aggregate).toBe(score)
    }
  })

  it('test_a_complete_reading_is_never_replaced_and_an_opinion_never_counts', async () => {
    t.variant(5)
    await t.readAll({ 5: 8 })
    const before = readdirSync(t.path('out/post/variants/readings')).sort()
    let done = await t.record('05', 'dev', answer(8.5))
    expect(done.stderr).toContain('variant 05 already has the 1 reading dev asks')
    expect(done.stderr).toContain('--opinion')
    expect(readdirSync(t.path('out/post/variants/readings')).sort()).toEqual(before)
    done = await recordOpinion('05', answer(8.5, undefined, { story: 'A second reader.' }))
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stdout.trim().endsWith('.o1.json')).toBe(true)
    done = await t.run('variants', 'rank', 'post', '--json')
    expect(JSON.parse(done.stdout).finalists).toEqual([])
    done = await t.run('variants', 'rank', 'post')
    expect(done.stdout).toContain('no variant above the threshold')
    expect(done.stdout).toContain('05 dev opinion, not counted: 8.5')
    expect(done.stdout).toContain('A second reader.')
  })

  it('test_the_opinions_are_in_the_json_of_a_finalist', async () => {
    t.variant(1)
    await t.readAll({ 1: 9 })
    await recordOpinion('01', answer(5))
    const done = await t.run('variants', 'rank', 'post', '--json')
    const finalist = JSON.parse(done.stdout).finalists[0]
    expect(finalist.score).toBe(9)
    expect(finalist.opinions.dev.map((o: any) => o.score)).toEqual([5])
  })

  it('test_the_new_settings_are_checked', async () => {
    const original = CONFIG + READER_TEST
    const cases: Record<string, string> = {
      'readings = 0\n': 'reader_test.readings is a whole number from 1',
      'aggregate = "max"\n': 'reader_test.aggregate is first, mean, median, min',
    }
    for (const [line, message] of Object.entries(cases)) {
      t.write('reelforge.toml', original.replace('threshold = 8\n', 'threshold = 8\n' + line))
      const done = await t.run('variants', 'check', 'post')
      expect(done.stderr, message).toContain(message)
    }
  })
})

describe('ExplicitChoiceTest', () => {
  const REASON = 'The author prefers the new cover'
  const choice = () => t.json('out/post/variants/choice.json')

  it('test_a_variant_at_the_threshold_is_picked_only_with_a_reason', async () => {
    t.variant(5)
    t.variant(6)
    await t.readAll({ 5: 8, 6: 7 })
    let done = await t.run('variants', 'pick', 'post', '05')
    expect(done.stderr).toContain('variant 05 is not a finalist: the finalists are none')
    expect(done.stderr).toContain('reelforge variants pick post 05 --below "<reason>"')
    expect(existsSync(t.path('out/post/variants/choice.json'))).toBe(false)
    done = await t.run('variants', 'pick', 'post', '05', '--below', ' ')
    expect(done.stderr).toContain('--below needs the reason')
    done = await t.run('variants', 'pick', 'post', '05', '--below', REASON, '--by', 'spati')
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stdout).toContain('below the threshold')
    expect(t.json('content/drafts/post/copy.json').hook).toBe('Variant five hook?')
    const found = choice()
    expect(found.version).toBe(2)
    expect(found.variant).toBe('05')
    expect(found.revision.length).toBe(16)
    const decision = found.decision
    expect(decision.by).toBe('spati')
    expect(decision.below_threshold).toBe(true)
    expect(decision.reason).toBe(REASON)
    expect(decision.score).toBe(8)
    expect(decision.scores).toEqual({ dev: 8 })
    expect(decision.thresholds).toEqual({ dev: 8 })
    expect(decision.finalists).toEqual([])
    expect(decision.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
    expect(checked()).toBeNull()
  })

  it('test_a_finalist_is_never_picked_below_and_a_choice_needs_every_reading', async () => {
    t.variant(1)
    t.variant(2)
    await t.readAll({ 1: 9 })
    let done = await t.run('variants', 'pick', 'post', '02', '--below', REASON)
    expect(done.stderr).toContain('incomplete, readings missing: 02 by dev')
    await t.readAll({ 2: 5 })
    done = await t.run('variants', 'pick', 'post', '01', '--below', REASON)
    expect(done.stderr).toContain('variant 01 is a finalist: pick it without --below')
    done = await t.run('variants', 'pick', 'post', '01')
    expect(done.exit, done.stderr).toBe(0)
    const decision = choice().decision
    expect(decision.below_threshold).toBe(false)
    expect(decision.reason).toBeNull()
    expect(decision.finalists).toEqual(['01'])
  })

  it('test_a_new_pick_keeps_the_previous_choice_in_the_history', async () => {
    t.variant(1)
    t.variant(5)
    await t.readAll({ 1: 9, 5: 8 })
    await t.run('variants', 'pick', 'post', '01')
    let done = await t.run('variants', 'pick', 'post', '05', '--below', REASON)
    expect(done.exit, done.stderr).toBe(0)
    const history = t.path('out/post/variants/choices')
    expect(readdirSync(history)).toEqual(['01.json'])
    expect(t.json('out/post/variants/choices/01.json').variant).toBe('01')
    expect(choice().variant).toBe('05')
    done = await t.run('variants', 'pick', 'post', '01', '--prune')
    expect(done.exit, done.stderr).toBe(0)
    expect(readdirSync(history).sort()).toEqual(['01.json', '02.json'])
  })

  it('test_the_old_choice_file_still_guards_the_text', async () => {
    t.variant(1)
    await t.readAll({ 1: 9 })
    await t.run('variants', 'pick', 'post', '01')
    const found = choice()
    t.write('out/post/variants/choice.json', JSON.stringify({ variant: found.variant, read: found.read, hidden: found.hidden }))
    expect(checked()).toBeNull()
    const copy = t.json('content/drafts/post/copy.json')
    copy.hook = 'Another hook?'
    t.write('content/drafts/post/copy.json', JSON.stringify(copy))
    expect(checked()).toContain('is not the variant 01 the readers read')
  })

  it('test_a_choice_whose_revision_is_not_its_text_stops', async () => {
    t.variant(1)
    await t.readAll({ 1: 9 })
    await t.run('variants', 'pick', 'post', '01')
    const found = choice()
    found.read.hook = 'Edited by hand?'
    t.write('out/post/variants/choice.json', JSON.stringify(found))
    expect(checked()).toContain('choice.json of post does not hold')
  })

  it('test_unpick_undoes_the_choice_and_keeps_it_in_the_history', async () => {
    let done = await t.run('variants', 'unpick', 'post')
    expect(done.stderr).toContain('no variant of post is picked')
    t.variant(1)
    await t.readAll({ 1: 9 })
    await t.run('variants', 'pick', 'post', '01')
    const copy = t.json('content/drafts/post/copy.json')
    copy.hook = 'Another hook?'
    t.write('content/drafts/post/copy.json', JSON.stringify(copy))
    done = await t.run('variants', 'unpick', 'post')
    expect(done.exit, done.stderr).toBe(0)
    expect(existsSync(t.path('out/post/variants/choice.json'))).toBe(false)
    const undone = t.json('out/post/variants/choices/01.json')
    expect(undone.variant).toBe('01')
    expect(undone).toHaveProperty('undone')
    expect(t.json('content/drafts/post/copy.json').hook).toBe('Another hook?')
    expect(checked()).toBeNull()
  })

  it('test_an_unknown_option_of_pick_stops', async () => {
    t.variant(1)
    await t.readAll({ 1: 9 })
    const done = await t.run('variants', 'pick', 'post', '01', '--force')
    expect(done.stderr).toContain('«--force» is not an option, they are --prune')
    expect(existsSync(t.path('out/post/variants/choice.json'))).toBe(false)
  })

  it('test_a_reason_is_never_an_option_and_the_history_never_overwrites', async () => {
    t.variant(1)
    t.variant(5)
    await t.readAll({ 1: 9, 5: 8 })
    const done = await t.run('variants', 'pick', 'post', '05', '--below', '--prune')
    expect(done.stderr).toContain('«--below» is not an option')
    await t.run('variants', 'pick', 'post', '01')
    await t.run('variants', 'pick', 'post', '05', '--below', REASON)
    await t.run('variants', 'pick', 'post', '01')
    unlinkSync(t.path('out/post/variants/choices/01.json'))
    await t.run('variants', 'pick', 'post', '05', '--below', REASON)
    expect(readdirSync(t.path('out/post/variants/choices')).sort()).toEqual(['02.json', '03.json'])
    expect(t.json('out/post/variants/choices/03.json').variant).toBe('01')
  })
})

