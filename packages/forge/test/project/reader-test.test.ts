// ReelForge's tests/test_reader_test.py: the reader test of a carousel. The `variants` commands
// (check, record, rank, pick, unpick), the reader requests, the readings and the choice are out of
// the port: what is left is the settings — [reader_test] of reelforge.toml checked when the
// project loads, the brief's header, the effective settings and their description, and the score
// of a reading and of several.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { main } from '../../src/project/cli.ts'
import { ConfigError, load } from '../../src/project/config.ts'
import * as readerSettings from '../../src/project/reader-settings.ts'
import { SettingsError, type Settings } from '../../src/project/reader-settings.ts'
import { append, handoffProject, read, remove, temporary, writeConfig } from './helpers-b.ts'

const DEV = ['clear', 'useful', 'new', 'concrete', 'worth saving']
const READER_TEST = `
[reader_test]
variants = 10
criteria = ["clear", "useful", "new", "concrete", "worth saving"]
scale = { min = 0, max = 2, step = 0.5 }
threshold = 8
profiles.dev = { file = "readers/dev.md" }
profiles.junior = { file = "readers/junior.md", criteria = ["clear", "doable"], \
scale = { min = 0, max = 2, step = 1 }, threshold = 2 }
`

/** A grid whose sum is `total`, filled from the first criterion. */
function scoresFor(total: number, criteria: string[] = DEV, step = 0.5): Map<string, number> {
  const scores = new Map<string, number>()
  let left = total
  for (const criterion of criteria) {
    const given = Math.min(2, left)
    scores.set(criterion, given)
    left -= given
  }
  expect(left === 0 && [...scores.values()].every((value) => Number.isInteger(value / step))).toBe(true)
  return scores
}

let root: string

/** A brief that picks the dev profile alone (and `brief` on top). */
function onlyDev(brief: Record<string, unknown> = {}): void {
  const values = { profiles: ['dev'], ...brief }
  const lines = Object.entries(values).map(([key, value]) => `${key} = ${JSON.stringify(value)}`)
  mkdirSync(join(root, 'out', 'post'), { recursive: true })
  writeFileSync(join(root, 'out', 'post', 'brief.md'), '+++\nid = "post"\n[reader_test]\n' + lines.join('\n') + '\n+++\n# Brief\n')
}

/** The effective settings of the reader test of `post`, as `variants` reads them: the
 * project's, with its brief's. */
function settings(): Settings {
  const config = load(root)
  const brief = join(config.renders, 'post', 'brief.md')
  const table = readerSettings.briefTable(brief)
  return readerSettings.effective(config.reader_test!, table, config.root, config.language, table && table.size ? brief : null)
}

/** The message the project stops with when it loads. */
function loadError(): string {
  try {
    load(root)
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError)
    return (error as Error).message
  }
  throw new Error('no ConfigError')
}

beforeEach(() => {
  root = handoffProject('reader-test')
  append(join(root, 'reelforge.toml'), READER_TEST)
  const readers = join(root, 'readers')
  mkdirSync(readers)
  writeFileSync(join(readers, 'dev.md'), 'A senior developer who reads on the train.')
  writeFileSync(join(readers, 'junior.md'), 'A junior developer in the first job.')
  onlyDev()
})
afterEach(() => remove(root))

describe('ReaderTestTest', () => {
  // Of the requests to the readers, only the threshold of the settings is in the port.
  it('test_ten_variants_ten_isolated_requests_and_no_render', () => {
    expect(settings().profiles[0]!.threshold).toBe(8n)
  })

  it('test_the_effective_settings_come_before_the_agents', () => {
    const printed = readerSettings.describe(settings()).join('\n')
    expect(printed).toContain('variants 10, language en')
    expect(printed).toContain('profile dev: clear, useful, new, concrete, worth saving; 0 to 2 in steps of 0.5; sum > 8 (dev.md)')
  })

  it('test_the_brief_picks_the_second_profile_with_its_own_grid', () => {
    onlyDev({ profiles: ['junior'], variants: 3 })
    const found = settings()
    expect(found.variants).toBe(3n)
    expect(found.profiles.map((p) => [p.name, p.criteria, p.threshold])).toEqual([['junior', ['clear', 'doable'], 2n]])
  })

  it('test_the_brief_cannot_name_an_unknown_profile', () => {
    onlyDev({ profiles: ['nobody'] })
    expect(settings).toThrow(SettingsError)
    expect(settings).toThrow('the profile «nobody» is not in [reader_test.profiles]')
  })

  // The message of `variants check` is the command's: what is left is that the project has none.
  it('test_a_project_without_the_option_keeps_its_flow', () => {
    writeConfig(root)
    expect(load(root).reader_test).toBeNull()
  })

  it('test_the_settings_are_checked_when_the_project_loads', async () => {
    const toml = join(root, 'reelforge.toml')
    const original = read(toml)
    for (const [old, [replacement, message]] of [
      ['threshold = 8\n', ['threshold = "high"\n', 'reader_test.threshold is a number']],
      ['variants = 10\n', ['variants = 0\n', 'reader_test.variants is a whole number']],
      ['step = 0.5 }', ['step = 0.3 }', 'the steps go from min to max exactly']],
    ] as const) {
      writeFileSync(toml, original.replace(old, replacement))
      expect(loadError(), message).toContain(message)
    }
    writeFileSync(toml, original + '\n[reader_test.extra]\n')
    let stderr = ''
    const scratch = temporary('reader-test-tmp')
    try {
      const code = await main(['info'], { stdout: () => {}, stderr: (text) => (stderr += text) }, { cwd: root, tmpdir: scratch })
      expect(code).not.toBe(0)
    } finally {
      remove(scratch)
    }
    expect(stderr).toContain('reader_test.extra is not a key of reader_test')
  })
})

describe('SeveralReadingsTest', () => {
  // Of the readings asked and ranked, only the settings are in the port.
  it('test_two_readings_are_asked_and_their_mean_ranks', () => {
    onlyDev({ readings: 2, aggregate: 'mean' })
    const profile = settings().profiles[0]!
    expect(profile.readings).toBe(2n)
    expect(profile.aggregate).toBe('mean')
    const readings = [8, 8.5].map((total) => Number(readerSettings.score(profile, scoresFor(total))))
    expect(readings).toEqual([8, 8.5])
    expect(readerSettings.combined(profile, readings)).toBe(8.25)
  })

  it('test_each_aggregate_gives_its_score', () => {
    const expected = { first: 9, mean: 8.5, median: 9, min: 7.5 }
    for (const [aggregate, score] of Object.entries(expected)) {
      onlyDev({ readings: 3, aggregate, threshold: 5 })
      const profile = settings().profiles[0]!
      const readings = [9, 7.5, 9].map((total) => Number(readerSettings.score(profile, scoresFor(total))))
      expect(Number(readerSettings.combined(profile, readings)), aggregate).toBe(score)
    }
  })

  it('scores read from JSON as ints stay ints, as in Python', () => {
    // ReelForge 0.16.0's Profile.score and combined on the same grid: [15, 10, 15, 10], then
    // first 15, mean 12.5, median 12.5, min 10.
    const expected: Record<string, bigint | number> = { first: 15n, mean: 12.5, median: 12.5, min: 10n }
    for (const [aggregate, value] of Object.entries(expected)) {
      onlyDev({ readings: 4, aggregate, threshold: 1 })
      const profile = settings().profiles[0]!
      const readings = [3n, 2n, 3n, 2n].map((each) => readerSettings.score(profile, new Map(profile.criteria.map((criterion) => [criterion, each]))))
      expect(readings).toEqual([15n, 10n, 15n, 10n])
      expect(readerSettings.combined(profile, readings), aggregate).toBe(value)
    }
  })

  it('test_the_new_settings_are_checked', () => {
    const toml = join(root, 'reelforge.toml')
    const original = read(toml)
    for (const [line, message] of [
      ['readings = 0\n', 'reader_test.readings is a whole number from 1'],
      ['aggregate = "max"\n', 'reader_test.aggregate is first, mean, median, min'],
    ] as const) {
      writeFileSync(toml, original.replace('threshold = 8\n', 'threshold = 8\n' + line))
      expect(loadError(), message).toContain(message)
    }
  })
})
