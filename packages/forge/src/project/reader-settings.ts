/**
 * The settings of the reader test (ReelForge's reader_settings.py): the optional `[reader_test]`
 * table of reelforge.toml, with one `[reader_test.profiles.<name>]` table per ideal reader of the
 * page, and the `[reader_test]` table of a Post brief's `+++` header, which overrides them for one
 * post.
 *
 *     [reader_test]
 *     variants = 10                      # how many text variants the agents write
 *     criteria = ["clear", "useful", "new", "concrete", "worth saving"]  # the grid
 *     scale = { min = 0, max = 2, step = 0.5 }  # the values a reader may give each criterion
 *     threshold = 8                      # a variant is a finalist only strictly above it
 *     compare = "sum"                    # optional: "sum" (default) or "mean" of the grid
 *     readings = 1                       # optional: fresh readers per variant and profile (1)
 *     aggregate = "mean"                 # optional: "first", "mean" (default), "median", "min"
 *     language = "it"                    # optional: the language of the reading
 *     hidden = ["note"]                  # optional: slide fields the reader never sees
 *
 *     [reader_test.profiles.dev-senior]  # one table per ideal reader
 *     file = "readers/dev-senior.md"     # who they are, from the project root
 *     threshold = 9                      # optional: criteria, scale, threshold, compare,
 *                                        # readings and aggregate of its own
 *
 * A value of the brief wins over the profile's, which wins over the page's. Criteria, scale,
 * threshold and variants have no default.
 */

import { repr as floatRepr, round, sum } from '../util/pyformat.ts'
import { isLanguage, CODES } from './language.ts'
import { distinct, filled, isDict, isInt, isList, isNumber, sorted, splitlines, str, strip, type Py, type PyDict } from './py.ts'
import { isFile, join, name, readText } from './pypath.ts'
import { loads, TOMLDecodeError } from './toml.ts'

/** The keys of [reader_test] and of the table of a profile. */
export const PAGE_KEYS = ['profiles', 'variants', 'criteria', 'scale', 'threshold', 'compare', 'readings', 'aggregate', 'language', 'hidden']
export const PROFILE_KEYS = ['file', 'criteria', 'scale', 'threshold', 'compare', 'readings', 'aggregate']
export const BRIEF_KEYS = PAGE_KEYS.filter((key) => key !== 'hidden')
/** The ways to turn the grid of one reading into its score. */
export const COMPARES = ['sum', 'mean']
/** The ways to turn the scores of several readings of one text into the score that ranks it. */
export const AGGREGATES = ['first', 'mean', 'median', 'min']
/** The slide fields no reader sees: what the engine draws or files, never text. */
export const HIDDEN = ['image', 'pose', 'kind', 'layout', 'theme', 'side', 'source']
/** The keys every profile needs from somewhere: itself, the page or the brief. */
export const REQUIRED = ['criteria', 'scale', 'threshold']

/** A [reader_test] table or a brief header that does not hold, in one line. */
export class SettingsError extends Error {}

const toNumber = (value: bigint | number): number => Number(value)

/** A score as people write it: 9 rather than 9.0 (an int is a bigint, a float a number). */
export function number(value: number): bigint | number {
  const rounded = round(value, 6)
  return Number.isInteger(rounded) ? BigInt(rounded) : rounded
}

/** str() of a score of number(). */
const shown = (value: bigint | number): string => (typeof value === 'bigint' ? value.toString() : floatRepr(value))

/** math.isclose(a, b, abs_tol=tolerance) with the default rel_tol of 1e-9. */
function isclose(a: number, b: number, tolerance: number): boolean {
  if (a === b) return true
  const diff = Math.abs(b - a)
  return diff <= Math.abs(1e-9 * b) || diff <= Math.abs(1e-9 * a) || diff <= tolerance
}

/** Python's round(x): to the nearest integer, ties to even. */
function roundInt(x: number): number {
  const floor = Math.floor(x)
  const diff = x - floor
  if (diff > 0.5) return floor + 1
  if (diff < 0.5) return floor
  return floor % 2 === 0 ? floor : floor + 1
}

export class Scale {
  readonly low: bigint | number
  readonly high: bigint | number
  readonly step: bigint | number
  constructor(
    low: bigint | number,
    high: bigint | number,
    step: bigint | number,
  ) {
    this.low = low
    this.high = high
    this.step = step
  }

  /** Whether `value` is a number of the scale: within it, on one of its steps. */
  holds(value: unknown): boolean {
    if (!isNumber(value)) return false
    if (!(this.low <= value && value <= this.high)) return false
    const steps = (toNumber(value) - toNumber(this.low)) / toNumber(this.step)
    return isclose(steps, roundInt(steps), 1e-9)
  }

  /** Every value of the scale, from the lowest. */
  values(): Array<bigint | number> {
    const count = roundInt((toNumber(this.high) - toNumber(this.low)) / toNumber(this.step))
    return Array.from({ length: count + 1 }, (_, n) => number(toNumber(this.low) + n * toNumber(this.step)))
  }

  asDict(): PyDict {
    return new Map<string, Py>([
      ['min', this.low],
      ['max', this.high],
      ['step', this.step],
    ])
  }

  toString(): string {
    const at = (value: bigint | number): string => shown(number(toNumber(value)))
    return `${at(this.low)} to ${at(this.high)} in steps of ${at(this.step)}`
  }
}

/** One ideal reader with its grid. */
export interface Profile {
  name: string
  file: string
  text: string
  criteria: string[]
  scale: Scale
  threshold: bigint | number
  compare: string
  readings: bigint
  aggregate: string
}

/** The score of one reading: the sum or the mean of its grid. */
/** A Python int (bigint) or float (number), as pyjson reads a score. */
export type Num = bigint | number

/** number() of a score of either kind: an int stays as it is. */
export const num = (value: Num): Num => (typeof value === 'bigint' ? value : number(value))

/** sum(values): exact while every value is an int; from the first float on, the float path of
 * CPython (Neumaier's compensated sum), the ints in it as doubles. */
export function numSum(values: readonly Num[]): Num {
  let whole = 0n
  let n = 0
  for (; n < values.length; n++) {
    const value = values[n]!
    if (typeof value !== 'bigint') break
    whole += value
  }
  if (n === values.length) return whole
  return sum([Number(whole), ...values.slice(n).map(Number)])
}

/** a / b, Python's true division: always a float. */
export const div = (a: Num, b: Num): number => Number(a) / Number(b)

/** a < b for two numbers of either kind. */
export const less = (a: Num, b: Num): boolean => a < b

/** min(values): the first of the lowest, of its own kind. */
export function numMin(values: readonly Num[]): Num {
  let found = values[0]!
  for (const value of values.slice(1)) if (less(value, found)) found = value
  return found
}

/** statistics.median(values) */
export function median(values: readonly Num[]): Num {
  const ordered = [...values].sort((a, b) => (less(a, b) ? -1 : less(b, a) ? 1 : 0))
  const middle = Math.floor(ordered.length / 2)
  if (ordered.length % 2 === 1) return ordered[middle]!
  return div(numSum([ordered[middle - 1]!, ordered[middle]!]), 2n)
}

/** The score of one reading for a profile: the sum or the mean of its criteria. A score read
 * from JSON is an int (bigint) or a float (number), as in Python. */
export function score(profile: Profile, scores: ReadonlyMap<string, unknown>): Num {
  const total = numSum(profile.criteria.map((criterion) => scores.get(criterion) as Num))
  return num(profile.compare === 'sum' ? total : div(total, BigInt(profile.criteria.length)))
}

/** The score of a variant from the scores of its readings, in the order they were recorded: the
 * first, their mean, their median or the lowest. */
export function combined(profile: Profile, scores: readonly Num[]): Num {
  if (profile.aggregate === 'first') return scores[0]!
  if (profile.aggregate === 'min') return numMin(scores)
  if (profile.aggregate === 'median') return num(median(scores))
  return num(div(numSum(scores), BigInt(scores.length)))
}

/** One line for a profile, as `variants check` prints it. */
export function describeProfile(profile: Profile): string {
  const several = profile.readings > 1n ? `; ${profile.readings} readings, ${profile.aggregate}` : ''
  return (
    `${profile.name}: ${profile.criteria.join(', ')}; ${profile.scale}; ${profile.compare} > ` +
    `${shown(number(toNumber(profile.threshold)))}${several} (${name(profile.file)})`
  )
}

/** The effective settings of the reader test of one post. */
export interface Settings {
  profiles: Profile[]
  variants: bigint
  language: string
  hidden: string[]
  brief: string | null
}

/** The [reader_test] table of reelforge.toml `file`, checked in shape (profile files are read
 * when a test runs): null without one. */
export function declared(file: string, table: Py | undefined): PyDict | null {
  if (table === undefined) return null
  if (!isDict(table)) throw new SettingsError(`${file}: reader_test is a table ([reader_test])`)
  known(file, 'reader_test', table, PAGE_KEYS)
  values(file, 'reader_test', table)
  const profiles = table.get('profiles')
  if (!isDict(profiles) || profiles.size === 0) {
    throw new SettingsError(
      `${file}: reader_test.profiles is missing: one [reader_test.profiles.<name>] table per ideal reader, with its file`,
    )
  }
  for (const [profileName, profile] of profiles) {
    const where = `reader_test.profiles.${profileName}`
    if (!isDict(profile)) throw new SettingsError(`${file}: ${where} is a table with file`)
    known(file, where, profile, PROFILE_KEYS)
    if (!filled(profile.get('file'))) throw new SettingsError(`${file}: ${where}.file is missing, the file that describes the reader`)
    values(file, where, profile)
    for (const key of REQUIRED) {
      if (!profile.has(key) && !table.has(key)) throw new SettingsError(`${file}: ${where} has no ${key}, and [reader_test] has none either`)
    }
  }
  const hidden = table.has('hidden') ? table.get('hidden') : []
  if (!isList(hidden) || !hidden.every(filled)) throw new SettingsError(`${file}: reader_test.hidden is a list of slide fields`)
  if (!table.has('variants')) throw new SettingsError(`${file}: reader_test.variants is missing, how many variants to write`)
  return table
}

/** The [reader_test] table of the `+++` header of the Post brief `brief`, if the brief exists and
 * has one, checked in shape. */
export function briefTable(brief: string): PyDict | null {
  if (!isFile(brief)) return null
  const lines = splitlines(readText(brief))
  if (lines.length === 0 || strip(lines[0]!) !== '+++') return null
  let end: number | null = null
  for (let n = 1; n < lines.length; n++) {
    if (strip(lines[n]!) === '+++') {
      end = n
      break
    }
  }
  if (end === null) throw new SettingsError(`${brief}: the +++ header is not closed`)
  let header: PyDict
  try {
    header = loads(lines.slice(1, end).join('\n'))
  } catch (error) {
    if (error instanceof TOMLDecodeError) throw new SettingsError(`${brief}: the header is not TOML (${error.message})`)
    throw error
  }
  const table = header.get('reader_test')
  if (table === undefined) return null
  if (!isDict(table)) throw new SettingsError(`${brief}: reader_test is a table ([reader_test])`)
  known(brief, 'reader_test', table, BRIEF_KEYS)
  values(brief, 'reader_test', table)
  const chosen = table.get('profiles')
  if (
    chosen !== undefined &&
    (!isList(chosen) || chosen.length === 0 || !chosen.every(filled) || distinct(chosen) !== chosen.length)
  ) {
    throw new SettingsError(`${brief}: reader_test.profiles is the list of the profiles that read this post, without repeats`)
  }
  return table
}

/** The settings of one post: the page's, the profile's, then the brief's, with the files of the
 * chosen profiles read from `root`. */
export function effective(page: PyDict, brief: PyDict | null, root: string, pageLanguage: string, briefPath: string | null = null): Settings {
  const given = brief ?? new Map<string, Py>()
  const declaredProfiles = page.get('profiles') as PyDict
  const chosen = (given.get('profiles') as string[] | undefined) ?? [...declaredProfiles.keys()]
  const unknown = chosen.filter((profile) => !declaredProfiles.has(profile))
  if (unknown.length) {
    throw new SettingsError(
      `${briefPath}: the profile «${unknown[0]}» is not in [reader_test.profiles], they are ${[...declaredProfiles.keys()].join(', ')}`,
    )
  }
  const profiles: Profile[] = []
  for (const profileName of chosen) {
    const own = declaredProfiles.get(profileName) as PyDict
    const value = (key: string, fallback: Py = null): Py => given.get(key) ?? own.get(key) ?? page.get(key) ?? fallback
    const file = join(root, own.get('file') as string)
    if (!isFile(file)) throw new SettingsError(`the profile «${profileName}» names ${file}, which does not exist`)
    const scale = value('scale') as PyDict
    profiles.push({
      name: profileName,
      file,
      text: strip(readText(file)),
      criteria: [...(value('criteria') as string[])],
      scale: new Scale(scale.get('min') as bigint, scale.get('max') as bigint, scale.get('step') as bigint),
      threshold: value('threshold') as bigint | number,
      compare: value('compare', 'sum') as string,
      readings: value('readings', 1n) as bigint,
      aggregate: value('aggregate', 'mean') as string,
    })
  }
  return {
    profiles,
    variants: (given.get('variants') ?? page.get('variants')) as bigint,
    language: (given.get('language') ?? page.get('language') ?? pageLanguage) as string,
    hidden: [...HIDDEN, ...((page.get('hidden') as string[] | undefined) ?? [])],
    brief: brief && brief.size ? briefPath : null,
  }
}

/** The lines `variants check` prints for the settings of one post. */
export function describe(settings: Settings): string[] {
  const source = settings.brief ? ` (brief ${settings.brief})` : ''
  return [`variants ${settings.variants}, language ${settings.language}${source}`, ...settings.profiles.map((p) => `profile ${describeProfile(p)}`)]
}

function known(file: string, where: string, table: PyDict, keys: string[]): void {
  const unknown = sorted([...table.keys()].filter((key) => !keys.includes(key)))
  if (unknown.length) throw new SettingsError(`${file}: ${where}.${unknown[0]} is not a key of ${where}, they are ${keys.join(', ')}`)
}

const wholeFromOne = (value: Py | undefined): boolean => isInt(value) && value >= 1n

/** The values of a table of the reader test that are present, each in its shape. */
function values(file: string, where: string, table: PyDict): void {
  if (table.has('variants') && !wholeFromOne(table.get('variants'))) throw new SettingsError(`${file}: ${where}.variants is a whole number from 1`)
  if (table.has('criteria')) {
    const criteria = table.get('criteria')
    if (!isList(criteria) || criteria.length === 0 || !criteria.every(filled) || distinct(criteria) !== criteria.length) {
      throw new SettingsError(`${file}: ${where}.criteria is a list of criterion names, without repeats`)
    }
  }
  if (table.has('scale')) {
    const scale = table.get('scale')
    const shape = `${file}: ${where}.scale is { min = 0, max = 2, step = 0.5 }`
    if (!isDict(scale) || scale.size !== 3 || !['min', 'max', 'step'].every((key) => scale.has(key))) throw new SettingsError(shape)
    if (![...scale.values()].every(isNumber)) throw new SettingsError(shape)
    const [low, high, step] = (['min', 'max', 'step'] as const).map((key) => scale.get(key) as bigint | number)
    if (step! <= 0 || high! <= low!) throw new SettingsError(`${shape}: max above min and a step above zero`)
    const steps = (toNumber(high!) - toNumber(low!)) / toNumber(step!)
    if (!isclose(steps, roundInt(steps), 1e-9)) throw new SettingsError(`${shape}: the steps go from min to max exactly`)
  }
  if (table.has('threshold') && !isNumber(table.get('threshold'))) throw new SettingsError(`${file}: ${where}.threshold is a number`)
  if (table.has('compare') && !COMPARES.includes(table.get('compare') as string)) {
    throw new SettingsError(`${file}: ${where}.compare is ${COMPARES.join(' or ')}`)
  }
  if (table.has('readings') && !wholeFromOne(table.get('readings'))) throw new SettingsError(`${file}: ${where}.readings is a whole number from 1`)
  if (table.has('aggregate') && !AGGREGATES.includes(table.get('aggregate') as string)) {
    throw new SettingsError(`${file}: ${where}.aggregate is ${AGGREGATES.join(', ')}`)
  }
  if (table.has('language') && !isLanguage(table.get('language'))) {
    throw new SettingsError(`${file}: ${where}.language is «${str(table.get('language'))}», they are ${CODES.join(', ')}`)
  }
}
