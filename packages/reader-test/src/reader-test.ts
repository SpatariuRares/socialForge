/**
 * The reader test of a carousel, before the render (ReelForge's reader_test.py): agents write
 * text variants of one post, a fresh ideal reader agent reads each one once per profile, and the
 * engine keeps the data: it checks the variants, writes what each reader sees, records the
 * readings, scores and ranks them, zips the finalists and puts the one the author picks in the
 * post. The settings are packages/project's readerSettings.
 *
 * Everything lives in <renders>/<post>/variants/, never in the post until the pick:
 *
 *     01/copy.json        a variant, written by the agents (01, 02, … : two digits or more)
 *     01/reader.json      what a reader sees: the visible text, written by `variants check`
 *     01/<profile>.md     the whole request to a fresh reader of that profile
 *     readings/01.<profile>.<key>.json  one recorded reading; the key is the hash of the text
 *                         read, the profile and its grid
 *     readings/01.<profile>.<key>.r2.json  the second reading of the same text (.r3, …)
 *     readings/01.<profile>.<key>.o1.json  an opinion: one more reader, shown, never counted
 *     ranking.json        the last ranking; finalists.zip the finalists alone
 *     choice.json         the picked variant, the text it was read with, its revision and the
 *                         decision (choice.ts reads it for check, render and the record)
 *     choices/01.json     the earlier choices, oldest first
 *     replaced/01.json    a copy.json of the post that a pick replaced
 *
 * The readers are simulated: their scores are neither feedback from real people nor a forecast
 * of saves on Instagram, and every message that shows them says so. This package never calls
 * them: it writes the requests and reads the answers.
 *
 * Paths are strings as ReelForge's Path writes them; a relative one is read from the working
 * folder of the process, as in ReelForge.
 */

import { copyFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { allModels, modelOf, ModelsError, PyException, type Scope } from '@social-forge/models'
import { paths, py, pyjson, pypath, readerSettings, type Config } from '@social-forge/project'
import type { Py, PyDict } from '@social-forge/models'
import { percent } from '@social-forge/pyformat'
import { ReaderTestError } from './errors.ts'
import { canonical, div, dumps, less, median, min, num, sha16, str, sum, type Num } from './py.ts'
import * as series from './series.ts'
import { zipped, type Member } from './zip.ts'

type Profile = readerSettings.Profile
type Settings = readerSettings.Settings

export const FOLDER = 'variants'
export const READINGS = 'readings'
export const CHOICE = 'choice.json'
export const CHOICES = 'choices'
/** The format of choice.json written by pick: 2 has the revision and the decision; a file
 * without `version` is the first format (variant, read, hidden), still guarded. */
export const CHOICE_VERSION = 2n
const VARIANT = /^[0-9]{2,}$/
/** The fields of copy.json a reader sees on top of the slides, when a model has them. */
export const TOP_VISIBLE = ['tag_hook', 'hook', 'setup', 'offer', 'proof', 'cta']
/** The lists of slides a reader sees, by model: the slides, or the news of a recap. */
export const SLIDE_LISTS = ['slides', 'news']
export const SIMULATED = 'Simulated readers: not feedback from real people, nor a forecast of saves on Instagram.'

export const PROMPTS: Record<string, string> = {
  it: `{profile}

---

Sei il lettore descritto nel profilo. Stai scorrendo Instagram. Leggi una volta il carosello in
ordine: la slide 1 è la copertina con il gancio, poi le slide nell'ordine della lista.
In prima persona, cosa racconteresti a un collega? Cosa hai capito e cosa stai deducendo? In quale
slide ti fermi o perdi il filo, e perché? Se ci sono numeri, che cosa confrontano? Cosa proveresti
domani? Rispondi solo in base al testo. Se manca un'informazione, dillo. Non riscrivere il
carosello.

Dopo il racconto valuta ogni voce di {grid} usando solo i valori di {scale}. Indica il dubbio più
importante e la slide a cui si riferisce.

Rispondi solo con questo JSON, nell'ordine: prima il racconto, poi i voti.
{answer}

Il carosello:
{carousel}
`,
  en: `{profile}

---

You are the reader described in the profile. You are scrolling Instagram. Read the carousel once,
in order: slide 1 is the cover with the hook, then the slides in the order of the list.
In the first person, what would you tell a colleague? What did you understand and what are you
inferring? On which slide do you stop or lose the thread, and why? If there are numbers, what do
they compare? What would you try tomorrow? Answer only from the text. If some information is
missing, say so. Do not rewrite the carousel.

After the story, score each item of {grid} using only the values of {scale}. Name the most
important doubt and the slide it refers to.

Answer only with this JSON, in this order: the story first, then the scores.
{answer}

The carousel:
{carousel}
`,
}

/** What the commands of the reader test run with: the project opened (openScope of
 * packages/models) and the clock of a pick and an unpick (now, unless a test gives its own). */
export interface Run {
  scope: Scope
  now?: () => Date
}

export interface Variant {
  id: string
  folder: string
  reader: PyDict | null
  problems: string[]
  duplicateOf: string | null
}

export const usable = (variant: Variant): boolean => variant.reader !== null && !variant.problems.length && variant.duplicateOf === null

export interface Status {
  settings: Settings
  variants: Variant[]
  /** The usable variants without every reading of the current text, per profile. */
  missing: Array<[variant: string, profile: string]>
  /** How many readings each of them still needs, by `variant/profile`. */
  needed: Map<string, number>
}

const neededKey = (variant: string, profile: string): string => `${variant}\u0000${profile}`

// The file system, relative paths from the working folder as Python reads them.

const isFile = pypath.isFile
const isDir = pypath.isDir
const join = pypath.join
const readText = (path: string): string => readFileSync(path, 'utf8')
const writeText = (path: string, text: string): void => writeFileSync(path, text)
const unlinkMissingOk = (path: string): void => rmSync(path, { force: true })
const listdir = (path: string): string[] => readdirSync(path)

export const variantsFolder = (cf: string, out: string): string => join(out, cf, FOLDER)

/** The effective settings of the reader test of `cf`: the project's, with its brief's. */
export function settingsOf(cf: string, out: string, config: Config): Settings {
  if (config.reader_test === null) {
    throw new ReaderTestError('the project has no reader test: add [reader_test] to reelforge.toml (reelforge/reader_settings.py has an example)')
  }
  const brief = join(out, cf, 'brief.md')
  try {
    const table = readerSettings.briefTable(brief)
    return readerSettings.effective(config.reader_test, table, config.root, config.language, table && table.size ? brief : null)
  } catch (error) {
    if (error instanceof readerSettings.SettingsError) throw new ReaderTestError(error.message)
    throw error
  }
}

/** What a reader sees of `copy`: the visible texts of the cover, then every slide in order with
 * its visible fields, never the caption, the sources, the images, the layout or the fields in
 * `hidden`. */
export function readerView(copy: PyDict, hidden: readonly string[]): PyDict {
  const view: PyDict = new Map()
  for (const key of TOP_VISIBLE) if (py.truthy(copy.get(key))) view.set(key, copy.get(key)!)
  for (const key of SLIDE_LISTS) {
    const slides = copy.get(key)
    if (Array.isArray(slides)) {
      view.set(
        'slides',
        slides.filter((slide): slide is PyDict => slide instanceof Map).map((slide) => new Map([...slide].filter(([name]) => !hidden.includes(name)))),
      )
      break
    }
  }
  return view
}

/** The key of a reading: the text read, the profile and its grid. */
export function readingKey(reader: PyDict, profile: Profile, language: string): string {
  const data: PyDict = new Map<string, Py>([
    ['read', reader],
    ['profile', profile.text],
    ['criteria', [...profile.criteria]],
    ['scale', profile.scale.asDict()],
    ['language', language],
  ])
  return sha16(canonical(data))
}

/** The whole request to a fresh reader: the profile, the reading instructions and the JSON of
 * the carousel, nothing else. */
export function prompt(reader: PyDict, profile: Profile, language: string): string {
  const first = profile.scale.values()[0]!
  const answer: PyDict = new Map<string, Py>([
    ['story', '...'],
    ['scores', new Map(profile.criteria.map((criterion) => [criterion, first]))],
    ['doubt', '...'],
    ['doubt_slide', 1n],
  ])
  const values: Record<string, string> = {
    profile: profile.text,
    grid: profile.criteria.join(', '),
    scale: profile.scale.values().map(str).join(', '),
    answer: dumps(answer),
    carousel: dumps(reader),
  }
  return (PROMPTS[language] ?? PROMPTS.en!).replace(/\{(profile|grid|scale|answer|carousel)\}/g, (_, name: string) => values[name]!)
}

/** The score of one reading: the sum or the mean of its grid. */
export function score(profile: Profile, scores: PyDict): Num {
  const total = sum(profile.criteria.map((criterion) => scores.get(criterion) as Num))
  return num(profile.compare === 'sum' ? total : div(total, BigInt(profile.criteria.length)))
}

/** The score of a variant from the scores of its readings, in the order they were recorded: the
 * first, their mean, their median or the lowest. */
export function combined(profile: Profile, scores: readonly Num[]): Num {
  if (profile.aggregate === 'first') return scores[0]!
  if (profile.aggregate === 'min') return min(scores)
  if (profile.aggregate === 'median') return num(median(scores))
  return num(div(sum(scores), BigInt(scores.length)))
}

/** The highest score of the grid: every criterion at the top of the scale. */
export function maximum(profile: Profile): Num {
  const times = profile.compare === 'sum' ? profile.criteria.length : 1
  return typeof profile.scale.high === 'bigint' ? profile.scale.high * BigInt(times) : profile.scale.high * times
}

/** Whether a score makes the variant a finalist for this profile: strictly above. */
export const passes = (profile: Profile, value: Num): boolean => less(profile.threshold, value)

/** `variants check`: every variant checked by the rules of its model and against exact
 * duplicates, what its reader sees and the request to each reader written, and the readings
 * still missing. */
export function status(cf: string, content: string, out: string, run: Run): Status {
  const { config } = run.scope
  const settings = settingsOf(cf, out, config)
  const saved = paths.postFolder(config, cf, content)
  if (!isDir(saved)) throw new ReaderTestError(`${cf} has no folder in ${content}: write its facts first`)
  const folder = variantsFolder(cf, out)
  const found = isDir(folder)
    ? listdir(folder)
        .filter((name) => isDir(join(folder, name)) && VARIANT.test(name))
        .sort((a, b) => a.length - b.length || py.compare(a, b))
    : []
  const variants = found.map((name) => checked({ id: name, folder: join(folder, name), reader: null, problems: [], duplicateOf: null }, cf, saved, settings, run.scope))
  const seen = new Map<string, string>()
  for (const variant of variants) {
    if (variant.reader === null || variant.problems.length) continue
    const text = canonical(variant.reader)
    if (seen.has(text)) variant.duplicateOf = seen.get(text)!
    else seen.set(text, variant.id)
  }
  const missing: Array<[string, string]> = []
  const needed = new Map<string, number>()
  for (const variant of variants) {
    const target = join(variant.folder, 'reader.json')
    if (!usable(variant)) {
      unlinkMissingOk(target)
      for (const profile of settings.profiles) unlinkMissingOk(join(variant.folder, `${profile.name}.md`))
      continue
    }
    writeText(target, dumps(variant.reader) + '\n')
    for (const profile of settings.profiles) {
      writeText(join(variant.folder, `${profile.name}.md`), prompt(variant.reader!, profile, settings.language))
      const have = readings(folder, variant, profile, settings).length
      const asked = Number(profile.readings)
      if (have < asked) {
        missing.push([variant.id, profile.name])
        needed.set(neededKey(variant.id, profile.name), asked - have)
      }
    }
  }
  return { settings, variants, missing, needed }
}

/** Python's ValueError and its subclasses, KeyError and TypeError: what `variants check` turns
 * into «copy.json does not compose (…)». */
const COMPOSE_ERRORS = ['KeyError', 'TypeError', 'ValueError', 'JSONDecodeError', 'UnicodeDecodeError', 'UnicodeError']

/** The variant with its reader's view, or with the problems that keep it from being read. */
function checked(variant: Variant, cf: string, saved: string, settings: Settings, scope: Scope): Variant {
  const file = join(variant.folder, 'copy.json')
  if (!isFile(file)) {
    variant.problems.push('copy.json is missing')
    return variant
  }
  let copy: Py
  try {
    copy = pyjson.loads(readText(file))
  } catch (error) {
    if (!(error instanceof pyjson.JSONDecodeError)) throw error
    variant.problems.push(`copy.json is not JSON (${error.message})`)
    return variant
  }
  if (!(copy instanceof Map)) {
    variant.problems.push('copy.json is not a JSON object')
    return variant
  }
  try {
    series.of(copy)
    modelOf(copy, scope).compose(cf, saved, copy, scope)
  } catch (error) {
    if (error instanceof series.SeriesError || error instanceof ModelsError) {
      variant.problems.push(error.message)
      return variant
    }
    const type = error instanceof PyException ? error.type : error instanceof pyjson.JSONDecodeError ? 'JSONDecodeError' : null
    if (type !== null && COMPOSE_ERRORS.includes(type)) {
      variant.problems.push(`copy.json does not compose (${(error as Error).message})`)
      return variant
    }
    throw error
  }
  variant.reader = readerView(copy, settings.hidden)
  if (!py.truthy(variant.reader.get('slides'))) variant.problems.push('copy.json has no slides for a reader')
  return variant
}

/** The file of the reading number `n` of a text: the first one without a number, then .r2, … */
function readingPath(folder: string, variant: string, profile: string, key: string, n = 1): string {
  return join(folder, READINGS, `${variant}.${profile}.${key}${n === 1 ? '' : `.r${n}`}.json`)
}

function opinionPath(folder: string, variant: string, profile: string, key: string, n: number): string {
  return join(folder, READINGS, `${variant}.${profile}.${key}.o${n}.json`)
}

function every(path: (n: number) => string): PyDict[] {
  const found: PyDict[] = []
  for (let file = path(1); isFile(file); file = path(found.length + 1)) found.push(pyjson.loads(readText(file)) as PyDict)
  return found
}

/** The readings of the current text of `variant` by `profile`, in the order they were recorded. */
function readings(folder: string, variant: Variant, profile: Profile, settings: Settings): PyDict[] {
  const key = readingKey(variant.reader!, profile, settings.language)
  return every((n) => readingPath(folder, variant.id, profile.name, key, n))
}

/** The opinions on the current text of `variant` by `profile`: shown, never counted. */
function opinions(folder: string, variant: Variant, profile: Profile, settings: Settings): PyDict[] {
  const key = readingKey(variant.reader!, profile, settings.language)
  return every((n) => opinionPath(folder, variant.id, profile.name, key, n))
}

/** What `variants check` prints: the effective settings, each variant and what is missing. */
export function checkReport(state: Status, cf: string): string {
  const described = readerSettings.describe(state.settings)
  const lines = [`reader test of ${cf}: ${described[0]}`, ...described.slice(1).map((line) => '  ' + line)]
  const written = state.variants.length
  if (BigInt(written) !== state.settings.variants) lines.push(`${written} variants written of the ${state.settings.variants} asked`)
  for (const variant of state.variants) {
    if (variant.problems.length) {
      const problems = py.splitlines(variant.problems.join('\n')).join('\n    ')
      lines.push(`variant ${variant.id}: not read, it does not work:\n    ${problems}`)
    } else if (variant.duplicateOf) {
      lines.push(`variant ${variant.id}: not read, same visible text as ${variant.duplicateOf}`)
    } else {
      const todo = state.settings.profiles
        .filter((profile) => state.missing.some(([vid, name]) => vid === variant.id && name === profile.name))
        .map((profile) => todoOf(state, variant.id, profile))
      lines.push(`variant ${variant.id}: ` + (todo.length ? `to read by ${todo.join(', ')}` : 'read by every profile'))
    }
  }
  if (!state.variants.some(usable)) lines.push('no variant a reader can read yet')
  else if (state.missing.length) lines.push(`readings missing: ${[...state.needed.values()].reduce((a, b) => a + b, 0)}, one fresh reader each`)
  else lines.push('every reading is there: reelforge variants rank ' + cf)
  return lines.join('\n')
}

function todoOf(state: Status, variant: string, profile: Profile): string {
  if (profile.readings === 1n) return profile.name
  return `${profile.name} (${state.needed.get(neededKey(variant, profile.name))} of ${profile.readings} readings missing)`
}

/** What `variants check --json` prints. */
export function checkJson(state: Status, cf: string, out: string): py.Json {
  const folder = variantsFolder(cf, out)
  const { settings } = state
  return {
    post: cf,
    settings: {
      variants: settings.variants,
      language: settings.language,
      brief: settings.brief,
      profiles: settings.profiles.map((profile) => ({
        name: profile.name,
        file: profile.file,
        criteria: [...profile.criteria],
        scale: profile.scale.asDict(),
        threshold: profile.threshold,
        compare: profile.compare,
        readings: profile.readings,
        aggregate: profile.aggregate,
      })),
    },
    variants: state.variants.map((variant) => ({
      id: variant.id,
      copy: join(variant.folder, 'copy.json'),
      usable: usable(variant),
      problems: variant.problems,
      duplicate_of: variant.duplicateOf,
    })),
    to_read: state.missing.map(([vid, profile]) => ({
      variant: vid,
      profile,
      prompt: join(folder, vid, `${profile}.md`),
      missing: BigInt(state.needed.get(neededKey(vid, profile))!),
    })),
  }
}

/** `variants record`: one reader's answer for a variant and a profile, checked, kept under the
 * key of the text read as its next reading (or, with `opinion`, as one more opinion). Returns the
 * path of the reading. */
export function record(cf: string, variantId: string, profileName: string, answer: string, content: string, out: string, run: Run, options: { opinion?: boolean } = {}): string {
  const opinion = options.opinion ?? false
  const state = status(cf, content, out, run)
  const variant = variantNamed(state, variantId)
  const profile = state.settings.profiles.find((p) => p.name === profileName)
  if (profile === undefined) {
    const names = state.settings.profiles.map((p) => p.name).join(', ')
    throw new ReaderTestError(`the profile «${profileName}» does not read ${cf}: they are ${names}`)
  }
  if (!usable(variant)) throw new ReaderTestError(`variant ${variant.id} cannot be read: ${checkReport(state, cf)}`)
  const reader = variant.reader!
  const reading = answerOf(answer, profile, (reader.get('slides') as Py[]).length + 1)
  const key = readingKey(reader, profile, state.settings.language)
  const folder = variantsFolder(cf, out)
  let n: number
  let path: string
  if (opinion) {
    n = opinions(folder, variant, profile, state.settings).length + 1
    path = opinionPath(folder, variant.id, profile.name, key, n)
  } else {
    n = readings(folder, variant, profile, state.settings).length + 1
    if (n > Number(profile.readings)) {
      const asked = `${profile.readings} reading` + (profile.readings > 1n ? 's' : '')
      throw new ReaderTestError(
        `variant ${variant.id} already has the ${asked} ${profile.name} asks: a reading is never replaced. To keep this reader's view without counting it, record it with --opinion`,
      )
    }
    path = readingPath(folder, variant.id, profile.name, key, n)
  }
  mkdirSync(pypath.parent(path), { recursive: true })
  const kept: PyDict = new Map<string, Py>([
    ['variant', variant.id],
    ['profile', profile.name],
    ['key', key],
    [opinion ? 'opinion' : 'reading', BigInt(n)],
    ...reading,
    ['score', score(profile, reading.get('scores') as PyDict)],
    ['criteria', [...profile.criteria]],
    ['scale', profile.scale.asDict()],
    ['language', state.settings.language],
    ['read', reader],
  ])
  writeText(path, dumps(kept) + '\n')
  return path
}

const FENCED = new RegExp(`^\`\`\`(?:json)?[${py.SPACE}]*([\\s\\S]*?)[${py.SPACE}]*\`\`\`$`)

/** The reading in a reader's `answer`, a JSON object (in a ```json fence too), or the reason it
 * does not hold: a failed reading leaves the test incomplete, never a guessed score. */
export function answerOf(answer: string, profile: Profile, slides: number): PyDict {
  let text = py.strip(answer)
  const fenced = FENCED.exec(text)
  if (fenced) text = fenced[1]!
  let data: Py
  try {
    data = pyjson.loads(text)
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new ReaderTestError(`the answer is not JSON (${error.message}): the reading is not kept`)
    throw error
  }
  if (!(data instanceof Map)) throw new ReaderTestError('the answer is not a JSON object: the reading is not kept')
  const problems: string[] = []
  for (const name of ['story', 'doubt']) if (!py.filled(data.get(name))) problems.push(`«${name}» is missing`)
  let scores = data.get('scores')
  if (!(scores instanceof Map)) {
    problems.push('«scores» is missing')
    scores = new Map()
  }
  const grid = scores as PyDict
  for (const criterion of profile.criteria) {
    if (!grid.has(criterion)) problems.push(`the score of «${criterion}» is missing`)
    else if (!profile.scale.holds(grid.get(criterion))) problems.push(`the score of «${criterion}» is ${str(grid.get(criterion))}, outside ${profile.scale}`)
  }
  const extra = py.sorted([...grid.keys()].filter((key) => !profile.criteria.includes(key)))
  if (extra.length) problems.push(`«${extra[0]}» is not a criterion of the grid`)
  const slide = data.get('doubt_slide')
  if (typeof slide !== 'bigint' || !(1n <= slide && slide <= BigInt(slides))) problems.push(`«doubt_slide» is a slide from 1 to ${slides}`)
  if (problems.length) throw new ReaderTestError('the reading does not hold, it is not kept: ' + problems.join('; '))
  return new Map<string, Py>([
    ['story', py.strip(data.get('story') as string)],
    ['scores', new Map(profile.criteria.map((criterion) => [criterion, num(grid.get(criterion) as Num)]))],
    ['doubt', py.strip(data.get('doubt') as string)],
    ['doubt_slide', slide!],
  ])
}

/** The variant named `given`: «04», «4» or «la 04» all name 04. */
export function variantNamed(state: Status, given: string): Variant {
  const digits = given.replace(/[^0-9]/g, '')
  for (const variant of state.variants) if (digits && BigInt(variant.id) === BigInt(digits)) return variant
  const ids = state.variants.map((variant) => variant.id).join(', ') || 'none'
  throw new ReaderTestError(`there is no variant «${given}»: they are ${ids}`)
}

export interface Ranked {
  variant: Variant
  /** The readings of each profile, in the order recorded. */
  readings: Map<string, PyDict[]>
  /** The score of each profile: its readings combined as its `aggregate` says. */
  scores: Map<string, Num>
  /** The share of its maximum each score is. */
  shares: Map<string, number>
  /** The opinions of each profile: shown, never in the scores. */
  opinions: Map<string, PyDict[]>
}

/** The score the ranking follows: with one profile its score; with more, the lowest share of the
 * maximum. */
export function rankedScore(entry: Ranked): Num {
  if (entry.scores.size === 1) return [...entry.scores.values()][0]!
  return num(min([...entry.shares.values()]))
}

export interface Ranking {
  state: Status
  ranked: Ranked[]
  finalists: Ranked[]
}

/** `variants rank`: every usable variant with its readings and scores, then the finalists,
 * those strictly above the threshold of every profile, by their score, then by id. Stops while a
 * reading is missing. Writes ranking.json and finalists.zip. */
export function rank(cf: string, content: string, out: string, run: Run): Ranking {
  const state = status(cf, content, out, run)
  if (state.missing.length) {
    const todo = state.missing.map(([vid, profile]) => `${vid} by ${profile}`).join(', ')
    throw new ReaderTestError(
      `the reader test of ${cf} is incomplete, readings missing: ${todo}. Run only those readers, record them (reelforge variants record), then rank again`,
    )
  }
  const candidates = state.variants.filter(usable)
  if (!candidates.length) throw new ReaderTestError(`${cf} has no variant a reader can read: reelforge variants check`)
  const folder = variantsFolder(cf, out)
  const { profiles } = state.settings
  const ranked: Ranked[] = candidates.map((variant) => {
    const found = new Map(profiles.map((profile) => [profile.name, readings(folder, variant, profile, state.settings).slice(0, Number(profile.readings))]))
    const shown = new Map(profiles.map((profile) => [profile.name, opinions(folder, variant, profile, state.settings)]))
    const scores = new Map(profiles.map((profile) => [profile.name, combined(profile, found.get(profile.name)!.map((reading) => score(profile, reading.get('scores') as PyDict)))]))
    const shares = new Map(profiles.map((profile) => [profile.name, div(scores.get(profile.name)!, maximum(profile))]))
    return { variant, readings: found, scores, shares, opinions: shown }
  })
  const finalists = ranked.filter((entry) => profiles.every((profile) => passes(profile, entry.scores.get(profile.name)!)))
  finalists.sort((a, b) => {
    const [x, y] = [rankedScore(a), rankedScore(b)]
    if (less(y, x)) return -1
    if (less(x, y)) return 1
    const [i, j] = [BigInt(a.variant.id), BigInt(b.variant.id)]
    return i < j ? -1 : i > j ? 1 : 0
  })
  writeRanking(folder, state, ranked, finalists)
  return { state, ranked, finalists }
}

const counts = (found: Map<string, PyDict[]>): PyDict => new Map([...found].map(([name, list]) => [name, BigInt(list.length)]))

function writeRanking(folder: string, state: Status, ranked: Ranked[], finalists: Ranked[]): void {
  const data = {
    simulated: SIMULATED,
    profiles: state.settings.profiles.map(readerSettings.describeProfile),
    finalists: finalists.map((entry) => entry.variant.id),
    variants: ranked.map((entry) => ({
      id: entry.variant.id,
      scores: entry.scores as PyDict,
      score: rankedScore(entry),
      readings: counts(entry.readings),
      opinions: counts(entry.opinions),
    })),
  }
  writeText(join(folder, 'ranking.json'), dumps(data) + '\n')
  const archive = join(folder, 'finalists.zip')
  unlinkMissingOk(archive)
  if (!finalists.length) return
  const members: Member[] = []
  const text = (value: PyDict): Uint8Array => Buffer.from(dumps(value) + '\n', 'utf8')
  for (const entry of finalists) {
    const vid = entry.variant.id
    members.push({ name: `${vid}/copy.json`, data: readFileSync(join(entry.variant.folder, 'copy.json')) })
    for (const [profile, found] of entry.readings) {
      found.forEach((reading, i) => members.push({ name: `${vid}/reading-${profile}${i > 0 ? `-${i + 1}` : ''}.json`, data: text(reading) }))
    }
    for (const [profile, found] of entry.opinions) {
      found.forEach((reading, i) => members.push({ name: `${vid}/opinion-${profile}-${i + 1}.json`, data: text(reading) }))
    }
  }
  writeFileSync(archive, zipped(members))
}

/** What `variants rank` prints: the finalists with hook, score, what each reader understood, the
 * main doubt and the copy; without finalists, the recurring problems. */
export function rankReport(cf: string, out: string, { state, ranked, finalists }: Ranking): string {
  const folder = variantsFolder(cf, out)
  const lines = state.settings.profiles.map((profile) => `profile ${readerSettings.describeProfile(profile)}`)
  if (!finalists.length) {
    lines.unshift(`${cf}: no variant above the threshold of every profile, of ${ranked.length} read. Stop before the render; the threshold stays.`)
    lines.push(...recurring(state, ranked), ...opinionLines(ranked), SIMULATED)
    return lines.join('\n')
  }
  lines.unshift(`${cf}: ${finalists.length} finalists of ${ranked.length} read, best first`)
  for (const entry of finalists) {
    const scores = [...entry.scores].map(([name, value]) => `${name} ${str(value)}`).join(', ')
    const hook = entry.variant.reader!.has('hook') ? str(entry.variant.reader!.get('hook')) : ''
    const value = rankedScore(entry)
    const shown = entry.scores.size === 1 ? str(num(value)) : `lowest ${percent(Number(value), 0)}`
    lines.push(`\n${entry.variant.id}  ${shown}  (${scores})  «${hook}»`)
    for (const [name, found] of entry.readings) {
      found.forEach((reading, i) => {
        const who = found.length === 1 ? name : `${name} reading ${i + 1} (${str(reading.get('score'))})`
        lines.push(`  ${who} understood: ${str(reading.get('story'))}`)
        lines.push(`  ${who} doubt (slide ${str(reading.get('doubt_slide'))}): ${str(reading.get('doubt'))}`)
      })
    }
    lines.push(...opinionLines([entry]))
    lines.push(`  ${join(entry.variant.folder, 'copy.json')}`)
  }
  lines.push(`\nfinalists: ${join(folder, 'finalists.zip')}`)
  lines.push(`pick one, even the only one: reelforge variants pick ${cf} <id>`)
  lines.push(SIMULATED)
  return lines.join('\n')
}

function opinionLines(ranked: Ranked[]): string[] {
  const lines: string[] = []
  for (const entry of ranked) {
    for (const [name, found] of entry.opinions) {
      for (const opinion of found) {
        lines.push(
          `  ${entry.variant.id} ${name} opinion, not counted: ${str(opinion.get('score'))}: ${str(opinion.get('story'))} ` +
            `(doubt, slide ${str(opinion.get('doubt_slide'))}: ${str(opinion.get('doubt'))})`,
        )
      }
    }
  }
  return lines
}

/** The recurring problems of the variants read: per profile the mean of each criterion, lowest
 * first, and the slides the doubts fall on most. */
export function recurring(state: Status, ranked: Ranked[]): string[] {
  const lines = ['recurring problems:']
  for (const profile of state.settings.profiles) {
    const all = ranked.flatMap((entry) => entry.readings.get(profile.name)!)
    const means = profile.criteria.map(
      (criterion) => [criterion, num(div(sum(all.map((reading) => (reading.get('scores') as PyDict).get(criterion) as Num)), BigInt(all.length)))] as const,
    )
    const weakest = [...means].sort(([c1, m1], [c2, m2]) => (less(m1, m2) ? -1 : less(m2, m1) ? 1 : py.compare(c1, c2)))
    lines.push(`  ${profile.name}, mean per criterion: ` + weakest.map(([criterion, mean]) => `${criterion} ${str(mean)}`).join(', '))
    const slides = new Map<Py, number>()
    const doubts = new Map<Py, string[]>()
    for (const reading of all) {
      const slide = reading.get('doubt_slide')!
      slides.set(slide, (slides.get(slide) ?? 0) + 1)
    }
    for (const entry of ranked) {
      for (const reading of entry.readings.get(profile.name)!) {
        const slide = reading.get('doubt_slide')!
        doubts.set(slide, [...(doubts.get(slide) ?? []), `${entry.variant.id}: ${str(reading.get('doubt'))}`])
      }
    }
    const order = [...slides].sort(([s1, n1], [s2, n2]) => n2 - n1 || (less(s1 as Num, s2 as Num) ? -1 : less(s2 as Num, s1 as Num) ? 1 : 0))
    for (const [slide, count] of order) {
      lines.push(`  ${profile.name}, slide ${str(slide)}, ${count} doubts:`)
      lines.push(...doubts.get(slide)!.map((doubt) => `    ${doubt}`))
    }
  }
  return lines
}

/** What `variants rank --json` prints. */
export function rankJson(cf: string, out: string, { state, ranked, finalists }: Ranking): py.Json {
  const folder = variantsFolder(cf, out)
  const readingJson = (reading: PyDict): py.Json => ({
    story: reading.get('story'),
    doubt: reading.get('doubt'),
    doubt_slide: reading.get('doubt_slide'),
    scores: reading.get('scores'),
    score: reading.get('score'),
  })
  const entryJson = (entry: Ranked): py.Json => ({
    id: entry.variant.id,
    hook: entry.variant.reader!.has('hook') ? entry.variant.reader!.get('hook') : '',
    score: rankedScore(entry),
    scores: entry.scores as PyDict,
    readings: Object.fromEntries([...entry.readings].map(([name, found]) => [name, readingJson(found[0]!)])),
    every_reading: Object.fromEntries([...entry.readings].map(([name, found]) => [name, found.map(readingJson)])),
    opinions: Object.fromEntries([...entry.opinions].map(([name, found]) => [name, found.map(readingJson)])),
    copy: join(entry.variant.folder, 'copy.json'),
  })
  return {
    post: cf,
    simulated: SIMULATED,
    finalists: finalists.map(entryJson),
    zip: finalists.length ? join(folder, 'finalists.zip') : null,
    recurring: finalists.length ? [] : recurring(state, ranked).slice(1),
  }
}

/** The revision of a text read: the hash of what its reader saw. */
export const revision = (read: py.Json): string => sha16(canonical(read))

export interface PickOptions {
  prune?: boolean
  below?: string | null
  by?: string | null
}

/** `variants pick`: the variant the author chose (`given`, «04» or «la 04») into the post's
 * copy.json among the drafts, with the text it was read with, its revision and the decision in
 * choice.json. A finalist is picked as it is; a variant every reader read that is not a finalist
 * only with `below`, the author's reason. An earlier choice moves to choices/. Never over an
 * approved or published post; a copy.json already there is kept in variants/replaced/. With
 * `prune`, the other variants, their readings, the ranking and the zip go: nothing else. */
export function pick(cf: string, given: string, content: string, out: string, run: Run, options: PickOptions = {}): string {
  const below = options.below ?? null
  const by = options.by ?? null
  const ranking = rank(cf, content, out, run)
  const { state, ranked, finalists } = ranking
  const chosen = variantNamed(state, given)
  const entry = ranked.find((item) => item.variant.id === chosen.id)
  if (entry === undefined) throw new ReaderTestError(`variant ${chosen.id} cannot be read: ${checkReport(state, cf)}`)
  const finalistIds = finalists.map((item) => item.variant.id)
  const isFinalist = finalistIds.includes(chosen.id)
  if (below !== null && !py.strip(below)) throw new ReaderTestError('--below needs the reason the author picks it under the threshold')
  if (isFinalist && below !== null) throw new ReaderTestError(`variant ${chosen.id} is a finalist: pick it without --below`)
  if (!isFinalist && below === null) {
    const ids = finalistIds.join(', ') || 'none'
    throw new ReaderTestError(
      `variant ${chosen.id} is not a finalist: the finalists are ${ids}. To choose it anyway, give the reason: reelforge variants pick ${cf} ${chosen.id} --below "<reason>"`,
    )
  }
  const { config } = run.scope
  const saved = notApproved(cf, content, 'picking a text never overwrites it', config)
  const folder = variantsFolder(cf, out)
  const target = join(saved, 'copy.json')
  const [text, seriesNote] = withSeries(target, readText(join(chosen.folder, 'copy.json')))
  if (isFile(target) && readText(target) !== text) {
    const replaced = join(folder, 'replaced')
    mkdirSync(replaced, { recursive: true })
    const count = listdir(replaced).filter((name) => name.endsWith('.json')).length + 1
    copyFileSync(target, join(replaced, `${String(count).padStart(2, '0')}.json`))
  }
  writeText(target, text)
  toHistory(folder)
  const choice = {
    version: CHOICE_VERSION,
    variant: chosen.id,
    read: chosen.reader,
    hidden: [...state.settings.hidden],
    revision: revision(chosen.reader),
    decision: {
      at: isoNow(run),
      by,
      below_threshold: !isFinalist,
      reason: below !== null ? py.strip(below) : null,
      score: rankedScore(entry),
      scores: entry.scores as PyDict,
      thresholds: new Map(state.settings.profiles.map((profile) => [profile.name, profile.threshold])) as PyDict,
      readings: counts(entry.readings),
      aggregates: new Map(state.settings.profiles.map((profile) => [profile.name, profile.aggregate])) as PyDict,
      finalists: finalistIds,
      simulated: SIMULATED,
    },
  }
  writeText(join(folder, CHOICE), dumps(choice) + '\n')
  if (options.prune) {
    for (const variant of state.variants) if (variant.id !== chosen.id) rmSync(variant.folder, { recursive: true })
    const readingsFolder = join(folder, READINGS)
    if (isDir(readingsFolder)) {
      for (const name of listdir(readingsFolder)) {
        if (name.endsWith('.json') && isFile(join(readingsFolder, name)) && name.split('.')[0] !== chosen.id) unlinkSync(join(readingsFolder, name))
      }
    }
    for (const archive of ['finalists.zip', 'ranking.json']) unlinkMissingOk(join(folder, archive))
  }
  let how = below !== null ? `, below the threshold: ${py.strip(below)}` : ''
  how += seriesNote ? `; ${seriesNote}` : ''
  return `${cf}: variant ${chosen.id} is the text of the post (${target})${how}`
}

/** The text of the picked variant with the series the post keeps (series.kept). A draft with a
 * wrong series stops, so a label set badly is fixed by hand, never lost. */
function withSeries(target: string, text: string): [string, string | null] {
  let draftCopy: Py = null
  if (isFile(target)) {
    try {
      draftCopy = pyjson.loads(readText(target))
    } catch (error) {
      if (!(error instanceof pyjson.JSONDecodeError)) throw error
    }
  }
  let draft: string | null = null
  try {
    draft = draftCopy instanceof Map ? series.of(draftCopy) : null
  } catch (error) {
    if (error instanceof series.SeriesError) throw new ReaderTestError(`${target}: ${error.message}; fix it, then pick again`)
    throw error
  }
  const copy = pyjson.loads(text) as PyDict
  const [named, note] = series.kept(draft, series.of(copy))
  if (py.equal(named, copy.has(series.FIELD) ? copy.get(series.FIELD) : null)) return [text, note]
  copy.set(series.FIELD, named)
  return [dumps(copy) + '\n', note]
}

/** `variants unpick`: the choice undone, moved to choices/ with when; the post's copy.json stays
 * as it is, and `check` and `render` no longer compare it with a variant. */
export function unpick(cf: string, content: string, out: string, run: Run): string {
  const folder = variantsFolder(cf, out)
  const current = join(folder, CHOICE)
  if (!isFile(current)) throw new ReaderTestError(`no variant of ${cf} is picked: nothing to undo`)
  notApproved(cf, content, 'its choice stays', run.scope.config)
  const choice = loadChoice(current)
  choice.set('undone', isoNow(run))
  writeText(current, dumps(choice) + '\n')
  const kept = toHistory(folder)
  return `${cf}: the choice of variant ${str(choice.get('variant'))} is undone (${kept}); copy.json stays as it is`
}

/** choice.json as a JSON object, or one line on what it is instead. */
export function loadChoice(file: string): PyDict {
  let choice: Py
  try {
    choice = pyjson.loads(readText(file))
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new ReaderTestError(`${file} is not JSON (${error.message})`)
    throw error
  }
  if (!(choice instanceof Map)) throw new ReaderTestError(`${file} is not a JSON object`)
  return choice
}

/** The folder of the post, or a stop when it is already approved or published. */
function notApproved(cf: string, content: string, why: string, config: Config): string {
  const saved = paths.postFolder(config, cf, content)
  const state = pypath.parent(saved)
  if ([config.approved, config.published].includes(pypath.name(state)) && pypath.normal(pypath.parent(state)) === pypath.normal(content)) {
    throw new ReaderTestError(`${cf} is already ${pypath.name(state)}: ${why}`)
  }
  return saved
}

/** Moves the current choice.json, if any, to choices/NN.json, the next number. */
function toHistory(folder: string): string | null {
  const current = join(folder, CHOICE)
  if (!isFile(current)) return null
  const history = join(folder, CHOICES)
  mkdirSync(history, { recursive: true })
  const numbers = listdir(history)
    .filter((name) => name.endsWith('.json') && /^[0-9]+$/.test(name.slice(0, -'.json'.length)))
    .map((name) => Number(name.slice(0, -'.json'.length)))
  const target = join(history, `${String(Math.max(0, ...numbers) + 1).padStart(2, '0')}.json`)
  renameSync(current, target)
  return target
}

/** datetime.now(UTC).isoformat(timespec="seconds"), from the clock of the run. */
function isoNow(run: Run): string {
  const now = (run.now ?? (() => new Date()))()
  return now.toISOString().replace(/\.\d{3}Z$/, '+00:00')
}

/** What a command needs ready before it runs, as ReelForge's ready(): the catalog of the blocks
 * and the models of the brand pack load, or the first one that does not stops. */
export function ready(scope: Scope): void {
  void scope.catalog
  allModels(scope)
}

