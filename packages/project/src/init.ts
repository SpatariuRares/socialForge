/**
 * `init`: a new project from the answers of its owner, reelforge.toml and a brand pack skeleton in
 * the current folder (ReelForge's init.py). It asks nothing: the `init` skill of the plugin asks
 * the questions, one at a time, and calls it with the answers, as flags or as a JSON file
 * (`--answers <file>`, the keys below; a flag wins over the file).
 *
 *     language        the content language of the posts (`page.language`), required
 *     page_type       the page type, one of the Page Type Presets, "educational" without
 *     formats         the formats usually produced, among reel, carousel and image
 *     name            the brand name, required unless brand_from gives it
 *     mark            the logo, an SVG with its viewBox; optional
 *     tokens          a CSS file of the tokens; without, a skeleton from `colors`
 *     colors          {background, text, accent, brand}: the colours of the skeleton tokens
 *     fonts           {display: {family, file, weight}, body: {…}}: the two woff2 fonts
 *     presenter       true: a [presenter] table and its folder, with the poses to draw
 *     post_types      {name: {model, facts_command}}: the post types and their source of facts
 *     hashtags        the fixed hashtags of every caption; without, one from the name
 *     closing         the line before the hashtags; without, a default in the content language
 *     emoji           whether the captions have emoji (true without)
 *     voice           voice and tone, a few sentences, written into the brand pack voice file
 *     brand_from      a brand pack folder to copy instead of the skeleton (name may still change)
 *     folders         {content, renders, examples, brand}: where they live, relative to the root
 *     states          {drafts, approved, published}: the names of the state folders
 *     providers       {speech, transcription, images, renderer}: the Provider of each kind
 *     images_settings {url, model, key_env, size}: the settings of images = "openai-compatible"
 *
 * If a reelforge.toml already exists here or in a folder above, init prints it (and its
 * brand.toml) and changes no file. If one of the files it would write already exists, or an answer
 * is wrong, it stops with the reason and writes nothing. It writes the project into a temporary
 * folder first and loads it there with the readers of this package, so what it writes is a
 * project they read. The files it writes are byte for byte those of ReelForge 0.16.0, comments
 * included.
 */

import { chmodSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import * as brand from './brand.ts'
import * as brandTexts from './brand-texts.ts'
import { ConfigError, FILE, find, load, PROVIDERS, providerTable } from './config.ts'
import { CODES, isLanguage, type Language } from './language.ts'
import * as pageTypes from './page-types.ts'
import { FORMATS } from './page-types.ts'
import { dumps, equal, filled, isDict, isList, oserror, reprString, SPACE, sorted, splitlinesKeep, str, strip, truthy, type Py, type PyDict } from './py.ts'
import { loads as jsonLoads, JSONDecodeError } from './pyjson.ts'
import { comparePaths, exists, isAbsolute, isDir, isFile, join, name as baseName, parent, parts, readText, relativeTo, resolve } from './pypath.ts'
import { described, schema, settingProblems, voiceFileSection, withSettings } from './registry.ts'
import { isHashtag } from './texts.ts'

export const FOLDERS = { content: 'content', renders: 'out', examples: 'examples', brand: 'brand' }
export const STATES = { drafts: 'drafts', approved: 'approved', published: 'published' }
/** The closing line of the captions without an answer, by content language. */
export const CLOSING: Record<Language, string> = { en: 'Follow for the next one.', it: 'Seguici per non perderti il prossimo.' }
export const COLORS = { background: '#f7f4ee', text: '#1d1b18', accent: '#e0a526' }
export const FONTS = {
  display: { family: 'Brand Display', file: 'fonts/display.woff2', weight: '700' },
  body: { family: 'Brand Body', file: 'fonts/body.woff2', weight: '400' },
}
/** The poses of a new presenter, one per role the engine blocks ask for. */
export const POSES = ['present', 'hello', 'explain', 'point', 'think', 'celebrate']
export const ROLES = { greet: 'hello', celebrate: 'celebrate', explain: 'explain', point: 'point', think: 'think', present: 'present' }
const COLOR = /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/
/** The answers that belong to the brand pack: with brand_from, only the name may change. */
export const BRAND_ANSWERS = ['mark', 'tokens', 'colors', 'fonts', 'presenter', 'hashtags', 'closing', 'emoji', 'voice']
const KNOWN_ANSWERS = ['language', 'page_type', 'formats', 'name', 'brand_from', 'post_types', 'folders', 'states', 'providers', 'images_settings', ...BRAND_ANSWERS]
/** The knowledge keys the skeleton suggests at another path than knowledge/<key>.md. */
const KNOWLEDGE_PATHS: Record<string, string> = { image_library: 'images', meme_library: 'memes', speech_voice: 'knowledge/speech-voice.toml' }

const tokens = (colors: Map<string, string>, display: string, body: string): string => `/* The tokens of the brand pack: the roles the engine blocks and formats read. */
:root {
  --color-bg: ${colors.get('background')};
  --color-bg-brand: ${colors.get('brand')};
  --color-surface: #ffffff;
  --color-text: ${colors.get('text')};
  --color-text-secondary: ${colors.get('text')};
  --color-text-on-action: #ffffff;
  --color-action: ${colors.get('text')};
  --color-accent: ${colors.get('accent')};
  --color-accent-border: ${colors.get('accent')};
  --lime-900: ${colors.get('text')};
  --font-display: '${display}', sans-serif;
  --font-body: '${body}', sans-serif;
  --display-stretch: 100%;
  --display-weight: 800;
  --weight-bold: 700;
}
`
const voiceFile = (voice: string): string => `# Voice and tone\n\n${voice}\n`

/** An answer is wrong or a file is in the way: the message says which, nothing is written. */
export class InitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InitError'
  }
}

/** `init --help` (or `-h`) was asked: the caller prints HELP. */
export class HelpRequested extends Error {}

export const HELP = `usage: forge-project init [answers…]

A new project in the current folder from the answers, as flags or as a JSON file; a flag wins
over the file. On a configured project it prints the configuration and changes no file.

  --answers <file.json>       the answers as a JSON object, with the keys below
  --language <code>           the content language of the posts (${CODES.join(', ')}), required
  --page-type <type>          the page type [${pageTypes.DEFAULT}]
  --formats <a,b>             the formats usually produced, among ${FORMATS.join(', ')}
  --name <name>               the brand name, required unless --brand-from gives it
  --mark <file.svg>           the logo, an SVG with its viewBox
  --tokens <file.css>         the CSS file of the tokens; without, a skeleton from the colours
  --background, --text, --accent, --brand <#hex>   the colours of the skeleton tokens
  --display-family, --display-file, --display-weight, --body-family, --body-file, --body-weight
  --presenter, --no-presenter a [presenter] table and its folder
  --post-type <name[=model]>  a post type, repeatable
  --facts-command <name=command>  the source of the facts of a post type, repeatable
  --hashtags <#a #b>          the fixed hashtags, separated by commas or spaces
  --closing <line>            the line before the hashtags
  --emoji yes|no              whether the captions have emoji
  --voice <text>              voice and tone, written into the brand pack voice file
  --brand-from <folder>       a brand pack to copy instead of the skeleton
  --content-folder, --renders-folder, --examples-folder, --brand-folder <folder>
  --drafts, --approved, --published <name>   the names of the state folders
  --speech, --transcription, --images, --renderer <name>   the Provider of each kind of work
  --images-url, --images-model, --images-key-env, --images-size   the settings of openai-compatible`

/** What init does on the folder `cwd`: the lines it prints (exit 0), or an InitError. Files are
 * written in `cwd`; `tmpdir` holds the staged project. */
export function run(argv: string[], cwd: string, tmpdir: string, warn: (line: string) => void): string {
  const root = resolve(cwd, '/')
  let existing: string | null
  try {
    existing = find(root)
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error
    existing = null
  }
  if (existing !== null) return existingProject(existing)
  const answers = parse(argv, root)
  const [written, todo] = write(root, answers, tmpdir, warn)
  const lines = written.map((path) => `wrote ${relativeTo(path, root)}`)
  if (todo.length) lines.push('to do:\n' + todo.map((line) => `- ${line}`).join('\n'))
  lines.push('next: reelforge info, then reelforge facts <type> <id>, copy.json, reelforge fill <id>')
  return lines.join('\n')
}

/** What init says on a configured project: the configuration and its brand pack, as they are. */
export function existingProject(file: string): string {
  const lines = [
    `${file} already exists: init changes no file. Edit it by hand, or remove it to start over. The configuration:`,
    '',
    rstripped(readText(file)),
  ]
  let pack: string
  try {
    pack = join(load(parent(file)).brand, brand.FILE)
  } catch (error) {
    if (error instanceof ConfigError) return lines.join('\n')
    throw error
  }
  if (isFile(pack)) lines.push('', `The brand pack, ${pack}:`, '', rstripped(readText(pack)))
  return lines.join('\n')
}

const rstripped = (text: string): string => text.replace(new RegExp(`[${SPACE}]+$`), '')

// The options of the command line, as argparse declares them in ReelForge.
type Kind = 'store' | 'append' | 'switch'
interface Option {
  dest: string
  kind: Kind
  choices?: string[]
  names: string
}

function options(): Map<string, Option> {
  const found = new Map<string, Option>()
  const add = (flag: string, kind: Kind = 'store', choices?: string[]): void => {
    const dest = flag.replace(/-/g, '_')
    found.set(`--${flag}`, { dest, kind, choices, names: `--${flag}` })
  }
  add('answers')
  for (const name of ['language', 'name', 'mark', 'tokens', 'closing', 'voice']) add(name)
  add('page-type')
  add('brand-from')
  add('formats')
  add('hashtags')
  add('emoji', 'store', ['yes', 'no'])
  const presenter: Option = { dest: 'presenter', kind: 'switch', names: '--presenter/--no-presenter' }
  found.set('--presenter', presenter)
  found.set('--no-presenter', presenter)
  for (const color of [...Object.keys(COLORS), 'brand']) add(color)
  for (const role of brand.FONT_ROLES) for (const key of ['family', 'file', 'weight']) add(`${role}-${key}`)
  add('post-type', 'append')
  add('facts-command', 'append')
  for (const key of Object.keys(FOLDERS)) add(`${key}-folder`)
  for (const key of Object.keys(STATES)) add(key)
  for (const kind of Object.keys(PROVIDERS)) add(kind)
  for (const key of imageKeys()) add(`images-${key.replace(/_/g, '-')}`)
  return found
}

/** The settings any Image Provider takes, the names of the images_settings answers. */
function imageKeys(): string[] {
  return [...new Set([...withSettings('images').values()].flatMap((settings) => settings.map((key) => key.name)))]
}

const NEGATIVE = /^-\d+$|^-\d*\.\d+$/

/** Whether argparse takes `arg` as an option string rather than as a value. */
function looksLikeOption(arg: string, known: Map<string, Option>): boolean {
  if (!arg.startsWith('-')) return false
  if (known.has(arg) || arg === '-h' || arg === '--help') return true
  if (arg.length === 1) return false
  if (arg.includes('=') && known.has(arg.slice(0, arg.indexOf('=')))) return true
  if (NEGATIVE.test(arg)) return false
  if (arg.includes(' ')) return false
  return true
}

/** The flags as argparse reads them (exit_on_error=False, allow_abbrev=False,
 * parse_known_args), and the arguments it does not know. */
function argparse(argv: string[]): [Map<string, string | string[] | boolean>, string[]] {
  const known = options()
  const flags = new Map<string, string | string[] | boolean>()
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--') {
      rest.push(...argv.slice(i))
      break
    }
    if (arg === '-h' || arg === '--help') throw new HelpRequested()
    if (!looksLikeOption(arg, known)) {
      rest.push(arg)
      continue
    }
    let flag = arg
    let explicit: string | null = null
    if (!known.has(arg) && arg.includes('=') && known.has(arg.slice(0, arg.indexOf('=')))) {
      flag = arg.slice(0, arg.indexOf('='))
      explicit = arg.slice(arg.indexOf('=') + 1)
    }
    const option = known.get(flag)
    if (!option) {
      rest.push(arg)
      continue
    }
    if (option.kind === 'switch') {
      if (explicit !== null) throw new InitError(`argument ${option.names}: ignored explicit argument ${reprString(explicit)}`)
      flags.set(option.dest, flag === '--presenter')
      continue
    }
    let value = explicit
    if (value === null) {
      const next = argv[i + 1]
      if (next === undefined || looksLikeOption(next, known) || next === '--') {
        throw new InitError(`argument ${option.names}: expected one argument`)
      }
      value = next
      i++
    }
    if (option.choices && !option.choices.includes(value)) {
      throw new InitError(`argument ${option.names}: invalid choice: ${reprString(value)} (choose from ${option.choices.map(reprString).join(', ')})`)
    }
    if (option.kind === 'append') flags.set(option.dest, [...((flags.get(option.dest) as string[] | undefined) ?? []), value])
    else flags.set(option.dest, value)
  }
  return [flags, rest]
}

const dict = (entries: Array<[string, Py]> = []): PyDict => new Map(entries)

/** The answers of the flags over those of `--answers`, in the shape of the JSON file. */
export function parse(argv: string[], cwd: string): PyDict {
  const [flags, rest] = argparse(argv)
  if (rest.length) throw new InitError(`unknown arguments: ${rest.join(' ')}`)
  const flag = (dest: string): string | undefined => flags.get(dest) as string | undefined
  const answers = flag('answers') ? answersFile(flag('answers')!, cwd) : dict()
  for (const table of ['colors', 'fonts', 'folders', 'states', 'post_types', 'providers', 'images_settings']) {
    if (answers.has(table) && !isDict(answers.get(table))) throw new InitError(`${table} in the answers file is a JSON object`)
  }
  const fonts = (answers.get('fonts') as PyDict | undefined) ?? dict()
  if ((fonts.has('display') && !isDict(fonts.get('display'))) || (fonts.has('body') && !isDict(fonts.get('body')))) {
    throw new InitError('fonts.display and fonts.body are objects with family, file and weight')
  }
  const formats = flag('formats')
  const hashtags = flag('hashtags')
  const plain: Array<[string, Py | undefined]> = [
    ['language', flag('language')],
    ['page_type', flag('page_type')],
    ['name', flag('name')],
    ['mark', flag('mark')],
    ['tokens', flag('tokens')],
    ['closing', flag('closing')],
    ['voice', flag('voice')],
    ['brand_from', flag('brand_from')],
    ['presenter', flags.get('presenter') as boolean | undefined],
    ['formats', formats ? formats.split(',').map(strip).filter(Boolean) : formats],
    ['hashtags', hashtags ? strip(hashtags).split(new RegExp(`[,${SPACE}]+`)) : hashtags],
    ['emoji', flag('emoji') === undefined ? undefined : flag('emoji') === 'yes'],
  ]
  for (const [key, value] of plain) if (value !== undefined) answers.set(key, value)
  const colors = [...Object.keys(COLORS), 'brand'].filter((color) => flag(color)).map((color): [string, Py] => [color, flag(color)!])
  if (colors.length) answers.set('colors', new Map([...((answers.get('colors') as PyDict | undefined) ?? []), ...colors]))
  for (const role of brand.FONT_ROLES) {
    const font = ['family', 'file', 'weight'].filter((key) => flag(`${role}_${key}`)).map((key): [string, Py] => [key, flag(`${role}_${key}`)!])
    if (font.length) {
      const all = setdefault(answers, 'fonts')
      all.set(role, new Map([...((all.get(role) as PyDict | undefined) ?? []), ...font]))
    }
  }
  for (const key of Object.keys(FOLDERS)) if (flag(`${key}_folder`)) setdefault(answers, 'folders').set(key, flag(`${key}_folder`)!)
  for (const key of Object.keys(STATES)) if (flag(key)) setdefault(answers, 'states').set(key, flag(key)!)
  for (const kind of Object.keys(PROVIDERS)) {
    const value = flag(kind)
    if (!value) continue
    const chosen = setdefault(answers, 'providers')
    // The settings in the file belong to the Provider the file chose: a flag that chooses
    // another one drops them, as it wins over the file.
    if (withSettings(kind).size && !equal(chosen.has(kind) ? chosen.get(kind) : value, value)) answers.delete(`${kind}_settings`)
    chosen.set(kind, value)
  }
  for (const key of imageKeys()) if (flag(`images_${key}`)) setdefault(answers, 'images_settings').set(key, flag(`images_${key}`)!)
  const postTypes = (flags.get('post_type') as string[] | undefined) ?? []
  const factsCommands = (flags.get('facts_command') as string[] | undefined) ?? []
  if (postTypes.length || factsCommands.length) {
    const types = setdefault(answers, 'post_types')
    for (const declared of postTypes) {
      const [name, , model] = partition(declared)
      // Without a model, the post type takes that of the preset (plan).
      if (!types.has(name)) types.set(name, dict())
      const type = types.get(name)
      if (model && isDict(type)) type.set('model', model)
    }
    for (const declared of factsCommands) {
      const [name, sign, command] = partition(declared)
      if (!sign || !strip(command)) throw new InitError(`--facts-command is name=command, not «${declared}»`)
      if (!types.has(name)) types.set(name, dict())
      const type = types.get(name)
      if (isDict(type)) type.set('facts_command', command)
    }
  }
  return answers
}

function partition(text: string): [string, string, string] {
  const at = text.indexOf('=')
  return at < 0 ? [text, '', ''] : [text.slice(0, at), '=', text.slice(at + 1)]
}

function setdefault(answers: PyDict, key: string): PyDict {
  if (!answers.has(key)) answers.set(key, dict())
  return answers.get(key) as PyDict
}

function answersFile(name: string, cwd: string): PyDict {
  let answers: Py
  try {
    answers = jsonLoads(readText(join(cwd, name)))
  } catch (error) {
    if (error instanceof JSONDecodeError) throw new InitError(`the answers file ${name} is not valid JSON (${error.message})`)
    if ((error as NodeJS.ErrnoException).code) throw new InitError(`the answers file ${name} cannot be read (${oserror(error, name)})`)
    throw error
  }
  if (!isDict(answers)) throw new InitError(`the answers file ${name} is a JSON object of answers`)
  return answers
}

/** Writes the project of `answers` in `root`: the files written and what is left to do. */
export function write(root: string, answers: PyDict, tmpdir: string, warn: (line: string) => void): [string[], string[]] {
  const [files, copied, todo] = plan(root, answers)
  const targets = [...[...files.keys()].map((name) => join(root, name)), ...[...copied.keys()].map((name) => join(root, name))]
  const inTheWay = targets.filter(exists)
  if (inTheWay.length) {
    throw new InitError(`these files already exist, init changes none of them: ${inTheWay.map((path) => relativeTo(path, root)).join(', ')}`)
  }
  const staged = realpathSync(mkdtempSync(join(tmpdir, 'tmp')))
  try {
    materialize(staged, files, copied)
    try {
      const project = load(staged)
      brand.load(project.brand, staged, warn)
      brandTexts.load(project.brand)
    } catch (error) {
      if (error instanceof ConfigError || error instanceof brandTexts.BrandError) {
        throw new InitError(`the answers make a project the engine cannot read: ${error.message}`)
      }
      throw error
    }
  } finally {
    rmSync(staged, { recursive: true, force: true })
  }
  materialize(root, files, copied)
  return [targets.sort(comparePaths), todo]
}

function materialize(root: string, files: Map<string, string>, copied: Map<string, string>): void {
  for (const [name, content] of files) {
    const path = join(root, name)
    mkdirSync(parent(path), { recursive: true })
    writeFileSync(path, content, 'utf8')
  }
  for (const [name, source] of copied) {
    const path = join(root, name)
    mkdirSync(parent(path), { recursive: true })
    // shutil.copy2: the bytes, the permission bits and the times.
    copyFileSync(source, path)
    const stat = statSync(source)
    chmodSync(path, stat.mode & 0o7777)
    utimesSync(path, stat.atime, stat.mtime)
  }
}

/** The files of the new project, relative to `root`: those written (name and text), those
 * copied (name and source), and the to-do lines. */
export function plan(root: string, answers: PyDict): [Map<string, string>, Map<string, string>, string[]] {
  const unknown = sorted([...answers.keys()].filter((key) => !KNOWN_ANSWERS.includes(key)))
  if (unknown.length) throw new InitError(`unknown answers: ${unknown.join(', ')}`)
  const folders = names(answers, 'folders', FOLDERS)
  const states = names(answers, 'states', STATES)
  const language = answers.get('language')
  if (!isLanguage(language)) {
    throw new InitError(`language is the content language of the posts, one of ${CODES.join(', ')}` + (truthy(language) ? `, not «${str(language)}»` : ''))
  }
  const pageType = answers.has('page_type') ? answers.get('page_type')! : pageTypes.DEFAULT
  if (typeof pageType !== 'string' || !pageTypes.names().includes(pageType)) {
    throw new InitError(`page_type is «${str(pageType)}», but the engine makes ${pageTypes.names().join(', ')}`)
  }
  const preset = pageTypes.resolved(pageType)
  const formats = answers.has('formats') ? answers.get('formats') : [...preset.formats]
  if (!pageTypes.knownFormats(formats)) throw new InitError(`formats is a list without repeats among ${FORMATS.join(', ')}`)
  const postTypes = postTypesOf(
    answers.has('post_types') ? answers.get('post_types') : dict([[preset.post_type, dict([['model', preset.model]])]]),
    preset.model,
  )
  const providers = providersOf((answers.get('providers') as PyDict | undefined) ?? dict())
  const imageSettings = imageSettingsOf(providers.get('images')!, answers.get('images_settings') ?? null)
  const files = new Map([[FILE, configToml(folders, states, pageType, language, formats, postTypes, providers, imageSettings)]])
  const voice =
    `for the voice of the reels: ${voiceFileSection(providers.get('speech')!)} (for example ` +
    `${knowledgePath(folders.get('brand')!, 'speech_voice')}; template: skills/voice/speech-voice.toml of the plugin)`
  if (truthy(answers.get('brand_from'))) {
    const [copied, pack, todo] = copiedBrand(root, answers, folders.get('brand')!)
    files.set(`${folders.get('brand')}/${brand.FILE}`, pack)
    return [files, copied, [...todo, voice]]
  }
  const [packFiles, todo] = skeleton(root, answers, folders.get('brand')!, language)
  for (const [name, text] of packFiles) files.set(name, text)
  return [files, new Map(), [...todo, voice]]
}

function names(answers: PyDict, key: string, defaults: Record<string, string>): Map<string, string> {
  const chosen = answers.has(key) ? answers.get(key) : dict()
  if (!isDict(chosen) || [...chosen.keys()].some((name) => !Object.hasOwn(defaults, name))) {
    throw new InitError(`${key} is a table with ${Object.keys(defaults).join(', ')}`)
  }
  const found = new Map<string, Py>([...Object.entries(defaults), ...chosen])
  for (const [name, value] of found) {
    if (!filled(value) || isAbsolute(value)) throw new InitError(`${key}.${name} is a folder relative to the project root`)
  }
  return found as Map<string, string>
}

/** The declared post types, each without a model with `model`, the one of the preset. */
function postTypesOf(declared: Py | undefined, model: string): Map<string, PyDict> {
  if (!isDict(declared) || declared.size === 0) throw new InitError('post_types is a table of post types, {name: {model, facts_command}}')
  for (const [name, postType] of declared) {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new InitError(`«${name}» is not a post type name: letters, digits, «_» and «-»`)
    if (!isDict(postType) || [...postType.keys()].some((key) => key !== 'model' && key !== 'facts_command')) {
      throw new InitError(`post_types.${name} is a table with model and facts_command`)
    }
  }
  return new Map(
    [...declared].map(([name, postType]) => {
      const type = postType as PyDict
      const found = dict([['model', truthy(type.get('model')) ? type.get('model')! : model]])
      if (truthy(type.get('facts_command'))) found.set('facts_command', type.get('facts_command')!)
      return [name, found]
    }),
  )
}

/** The Provider of every kind of work, in the order of the engine: the chosen one, else the
 * default. init takes one Image Provider: a list would lose the settings of all but the first. */
function providersOf(chosen: PyDict): Map<string, string> {
  if (isList(chosen.get('images'))) {
    throw new InitError(
      'providers.images takes one Image Provider here: add the others later to providers.images of reelforge.toml, in order of preference',
    )
  }
  try {
    return providerTable(chosen)
  } catch (error) {
    if (error instanceof ConfigError) throw new InitError(error.message)
    throw error
  }
}

/** The settings of the Image Provider `name` for its section [images.<name>]. */
function imageSettingsOf(name: string, given: Py): Map<string, Py> {
  const settings = schema('images', name)
  if (settings === null) {
    if (given !== null) {
      throw new InitError(`images_settings are the settings of ${[...withSettings('images').keys()].join(', ')}, but images is ${name}, which has none`)
    }
    return new Map()
  }
  const keys = settings.map((key) => key.name)
  const table = given === null ? dict() : given
  if (!isDict(table) || [...table.keys()].some((key) => !keys.includes(key))) throw new InitError(`images_settings is a table with ${keys.join(', ')}`)
  const [absent, wrong] = settingProblems(settings, table)
  if (absent.length) {
    throw new InitError(`images is ${name}, whose settings (images_settings, or the --images-<setting> flags) lack ${described(absent)}`)
  }
  if (wrong.length) throw new InitError(`images_settings.${wrong[0]!.name} (${wrong[0]!.what}) is a non-empty string`)
  return new Map(keys.filter((key) => (table.get(key) ?? null) !== null).map((key) => [key, table.get(key)!]))
}

/** A TOML value: JSON strings and lists of strings are valid TOML. */
const q = (value: Py): string => dumps(value)

function configToml(
  folders: Map<string, string>,
  states: Map<string, string>,
  pageType: string,
  language: string,
  formats: Py[],
  postTypes: Map<string, PyDict>,
  providers: Map<string, string>,
  imageSettings: Map<string, Py>,
): string {
  const lines = [
    '# The configuration of the project, written by `reelforge init`. Fields and allowed',
    '# values: src/reelforge/config.py of the engine. Paths are relative to this file.',
    '',
    '[folders]',
    ...[...folders].map(([key, value]) => `${key} = ${q(value)}`),
    '',
    '[states]',
    ...[...states].map(([key, value]) => `${key} = ${q(value)}`),
    '',
    '[page]',
    `type = ${q(pageType)}`,
    `language = ${q(language)}`,
    `formats = ${q(formats)}`,
  ]
  for (const [name, postType] of postTypes) {
    lines.push('', `[post_types.${name}]`, `model = ${q(postType.get('model')!)}`)
    if (postType.has('facts_command')) lines.push(`facts_command = ${q(postType.get('facts_command')!)}`)
  }
  lines.push('', '[providers]', ...[...providers].map(([kind, name]) => `${kind} = ${q(name)}`))
  if (imageSettings.size) {
    lines.push('', `[images.${providers.get('images')}]`)
    lines.push(...[...imageSettings].map(([key, value]) => `${key} = ${q(value)}`))
  }
  return lines.join('\n') + '\n'
}

/** The files of the brand pack of `brand_from`, copied into `folder`, and its brand.toml with the
 * paths moved there (and the name, if answered). */
function copiedBrand(root: string, answers: PyDict, folder: string): [Map<string, string>, string, string[]] {
  const given = BRAND_ANSWERS.filter((key) => answers.has(key))
  if (given.length) {
    throw new InitError(`with brand_from the brand pack comes from that folder: drop ${given.join(', ')} (only name can change)`)
  }
  const source = resolve(join(root, str(answers.get('brand_from'))), root)
  if (!isFile(join(source, brand.FILE))) throw new InitError(`brand_from is ${source}, a folder without ${brand.FILE}`)
  let toml = readText(join(source, brand.FILE)).replaceAll(`"${baseName(source)}/`, `"${folder}/`)
  const name = answers.get('name')
  if (truthy(name)) toml = renamed(toml, name as string, join(source, brand.FILE))
  const copied = new Map<string, string>()
  for (const path of walk(source).sort(comparePaths)) {
    if (isFile(path) && baseName(path) !== brand.FILE && !parts(path).includes('__pycache__')) {
      copied.set(`${folder}/${relativeTo(path, source)}`, path)
    }
  }
  return [copied, toml, []]
}

/** Path.rglob("*"): every path under `folder`, without following the links to folders. */
function walk(folder: string): string[] {
  const found: string[] = []
  let entries: string[]
  try {
    entries = readdirSync(folder)
  } catch {
    return found
  }
  for (const entry of entries) {
    const path = join(folder, entry)
    found.push(path)
    if (!lstatSync(path).isSymbolicLink() && isDir(path)) found.push(...walk(path))
  }
  return found
}

/** brand.toml with `name` in place of the name of its [identity] table. */
function renamed(toml: string, name: string, file: string): string {
  const lines = splitlinesKeep(toml)
  let table: string | null = null
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!
    if (line.startsWith('[')) table = strip(line)
    else if (table === '[identity]' && new RegExp(`^name[${SPACE}]*=`).test(line)) {
      lines[n] = `name = ${q(name)}\n`
      return lines.join('')
    }
  }
  throw new InitError(`${file} has no name in [identity] to replace`)
}

/** brand.toml and the files it names, from the answers; what is still to provide goes in the
 * to-do lines. */
function skeleton(root: string, answers: PyDict, folder: string, language: Language): [Map<string, string>, string[]] {
  const name = answers.get('name')
  if (!filled(name)) throw new InitError('name is the brand name, the one in the brand slot of every block')
  const files = new Map<string, string>()
  const todo: string[] = []
  const given = (key: string, meaning: string): string | null => {
    const value = answers.get(key) ?? null
    if (value === null) return null
    if (typeof value !== 'string' || !isFile(join(root, value))) throw new InitError(`${key} is ${meaning}, a file that exists (not «${str(value)}»)`)
    return relative(root, join(root, value))
  }
  const mark = given('mark', 'the logo, an SVG with its viewBox')
  const fonts = fontsOf(root, answers.has('fonts') ? answers.get('fonts') : dict(), folder, todo)
  let tokensFile = given('tokens', 'the CSS file of the tokens')
  if (tokensFile === null) {
    tokensFile = `${folder}/tokens.css`
    files.set(tokensFile, tokens(colorsOf(answers.has('colors') ? answers.get('colors') : dict()), fonts.get('display')!.get('family')!, fonts.get('body')!.get('family')!))
  }
  const answered = answers.get('hashtags')
  const hashtags = truthy(answered) ? answered! : [`#${name.toLowerCase().replace(/[^0-9a-z]/g, '')}`]
  if (!isList(hashtags) || hashtags.some((tag) => typeof tag !== 'string' || !isHashtag(tag))) {
    throw new InitError(`hashtags is a list of hashtags like «#word», not ${str(hashtags)}`)
  }
  const closing = truthy(answers.get('closing')) ? answers.get('closing')! : CLOSING[language]
  const emoji = answers.has('emoji') ? answers.get('emoji') : true
  if (typeof emoji !== 'boolean') throw new InitError('emoji is true or false')
  const voice = answers.get('voice') ?? null
  if (voice !== null && !filled(voice)) throw new InitError('voice is the voice and tone of the page, a text')
  files.set(`${folder}/voice.md`, voiceFile(voice ? strip(voice as string) : 'To write: who the page talks to, and how.'))
  if (!voice) todo.push(`write the voice and tone of the page in ${folder}/voice.md`)
  const presenter = answers.has('presenter') ? answers.get('presenter') : false
  if (typeof presenter !== 'boolean') throw new InitError('presenter is true or false')
  const lines = [
    '# The brand pack, written by `reelforge init`. Fields: src/reelforge/brand.py and',
    '# src/reelforge/brand_texts.py of the engine. Paths are relative to the project root,',
    '# except texts.voice, relative to this folder.',
    '',
    '[identity]',
    `name = ${q(name)}`,
    ...(mark ? [`mark = ${q(mark)}`] : []),
    '',
    '[style]',
    `tokens = ${q(tokensFile)}`,
  ]
  for (const role of brand.FONT_ROLES) {
    const font = fonts.get(role)!
    lines.push('', `[style.fonts.${role}]`, `family = ${q(font.get('family')!)}`, `file = ${q(font.get('file')!)}`, `weight = ${q(font.get('weight')!)}`)
  }
  if (presenter) {
    const poses = `${folder}/presenter`
    lines.push(
      '',
      '[presenter]',
      `folder = ${q(poses)}`,
      'base_outfit = "base"',
      `poses = ${q(POSES)}`,
      '',
      '[presenter.roles]',
      ...Object.entries(ROLES).map(([role, pose]) => `${role} = ${q(pose)}`),
    )
    todo.push(`draw the presenter with the init-presenter skill: one PNG per pose in ${poses}/base/ (${POSES.join(', ')})`)
  } else {
    todo.push('no presenter: add one later with the init-presenter skill')
  }
  lines.push(
    '',
    '[texts]',
    `hashtags = ${q(hashtags)}`,
    `closing = ${q(closing)}`,
    `emoji = ${emoji ? 'true' : 'false'}`,
    'avoid = []',
    'voice = "voice.md"',
    '',
    '# The project files the skills of the plugin read (`reelforge info --json`), relative to',
    '# the project root. All optional; voice defaults to texts.voice.',
    '[knowledge]',
    ...Object.entries(brand.KNOWLEDGE).flatMap(([key, meaning]) => [`# ${key}: ${meaning}`, `# ${key} = ${q(knowledgePath(folder, key))}`]),
  )
  files.set(`${folder}/${brand.FILE}`, lines.join('\n') + '\n')
  return [files, todo]
}

/** Where the skeleton suggests the knowledge file `key`. */
function knowledgePath(folder: string, key: string): string {
  return `${folder}/${KNOWLEDGE_PATHS[key] ?? `knowledge/${key}.md`}`
}

function fontsOf(root: string, answered: Py | undefined, folder: string, todo: string[]): Map<string, Map<string, string>> {
  if (!isDict(answered) || [...answered.keys()].some((role) => !(brand.FONT_ROLES as readonly string[]).includes(role))) {
    throw new InitError(`fonts is a table with ${brand.FONT_ROLES.join(' and ')}`)
  }
  const fonts = new Map<string, Map<string, string>>()
  for (const role of brand.FONT_ROLES) {
    const own = truthy(answered.get(role)) ? (answered.get(role) as PyDict) : dict()
    const font = new Map<string, Py>([...Object.entries(FONTS[role]), ...own])
    if ([...font.keys()].some((key) => !['family', 'file', 'weight'].includes(key)) || ![...font.values()].every(filled)) {
      throw new InitError(`fonts.${role} is a table with family, file and weight, strings`)
    }
    if (own.has('file')) {
      const file = font.get('file') as string
      if (!isFile(join(root, file))) throw new InitError(`fonts.${role}.file is a woff2 file that exists, not «${file}»`)
      font.set('file', relative(root, join(root, file)))
    } else {
      font.set('file', `${folder}/${font.get('file')}`)
      todo.push(`put the ${role} font, a woff2, at ${font.get('file')}`)
    }
    fonts.set(role, font as Map<string, string>)
  }
  return fonts
}

function colorsOf(answered: Py | undefined): Map<string, string> {
  const keys = [...Object.keys(COLORS), 'brand']
  if (!isDict(answered) || [...answered.keys()].some((key) => !keys.includes(key))) {
    throw new InitError(`colors is a table with ${Object.keys(COLORS).join(', ')} and brand`)
  }
  const colors = new Map<string, Py>([...Object.entries(COLORS), ...answered])
  if (!colors.has('brand')) colors.set('brand', colors.get('accent')!)
  for (const [key, value] of colors) {
    if (typeof value !== 'string' || !COLOR.test(value)) throw new InitError(`colors.${key} is a hex colour like «#1d1b18», not «${str(value)}»`)
  }
  return colors as Map<string, string>
}

/** `path` relative to the project root if it is inside, otherwise absolute. */
function relative(root: string, path: string): string {
  const found = resolve(path, root)
  return relativeTo(found, root) ?? found
}

