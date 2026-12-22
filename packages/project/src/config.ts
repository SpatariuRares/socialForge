/**
 * The project configuration: reelforge.toml at the root of the project, found by walking up from
 * the current folder (ReelForge's config.py). It says where content, renders, examples and the
 * brand pack live, what the state folders are called, the page type, the content language and the
 * formats usually produced. Folders are relative to the file. If the file or a field is missing it
 * stops with `ConfigError`, never with a guessed value.
 *
 *     python_path = ["social"]      # optional: the folders of the brand pack modules
 *
 *     [folders]
 *     content = "social/content"    # texts and facts of the posts, one folder per state
 *     renders = "social/out"        # HyperFrames projects and renders, regenerable
 *     examples = "social/examples"  # trial posts (--example), never with the real posts
 *     brand = "social/assets/brand" # the brand pack
 *     reference = "social/reference"  # optional: the copy of the example projects
 *
 *     [states]
 *     drafts = "drafts"
 *     approved = "approved"
 *     published = "published"
 *
 *     [page]
 *     type = "educational"          # a Page Type Preset of page_types/
 *     language = "en"               # the language of the posts, a code of language.ts
 *     formats = ["reel", "carousel", "image"]  # optional: without, those of the preset
 *     account = "my.page"           # optional: the Instagram account of the page
 *
 *     [post_types.startup]           # optional: the post types, with their default model
 *     model = "startup"
 *     facts_command = ["python3", "facts.py"]  # optional: the source of the facts
 *
 *     [providers]                    # optional: the Provider of each kind of work
 *     speech = "elevenlabs"          # or "openai-compatible"
 *     transcription = "openai-compatible"
 *     images = "codex"               # or "openai-compatible", "agy", or a list like ["agy", "codex"]
 *     renderer = "hyperframes"
 *
 *     [images.openai-compatible]     # only with images = "openai-compatible"
 *     url = "http://localhost:8080"  # the address of the server, without /v1
 *     model = "gpt-image-1"
 *     key_env = "IMAGES_API_KEY"     # the name of the variable with the key, never the key
 *     size = "1024x1024"             # optional: without it the server picks
 *
 *     [checks]                       # optional: project check commands
 *     commands = [["python3", "check.py"]]
 *     after_render = [["python3", "layout.py"]]
 *
 *     [reader_test]                  # optional: the reader test (reader-settings.ts)
 *
 * `python_path` is read and checked (a list of folders that exist) but nothing is imported: the
 * Python modules of a brand pack belong to ReelForge.
 */

import { ConfigError } from './errors.ts'
import { CODES, isLanguage } from './language.ts'
import * as pageTypes from './page-types.ts'
import { FORMATS, knownFormats, PresetError, type Preset } from './page-types.ts'
import { filled, isDict, isList, oserror, str, strip, within, type Py, type PyDict } from './py.ts'
import { isDir, isFile, join, name as baseName, parent, parents, readText, resolve } from './pypath.ts'
import * as readerSettings from './reader-settings.ts'
import { joined, names as registryNames, REGISTRIES, schema, settingProblems, requiredSettings, type ProviderSettings } from './registry.ts'
import { split } from './shlex.ts'
import { loads, TOMLDecodeError } from './toml.ts'

export { ConfigError }

export const FILE = 'reelforge.toml'
/** The file of the brand pack, in folders.brand: config reads only its [preset] table. */
export const BRAND_FILE = 'brand.toml'
export const FOLDERS: Record<string, string> = {
  content: 'the content folder',
  renders: 'the renders folder',
  examples: 'the examples folder',
  brand: 'the brand pack folder',
}
export const STATES: Record<string, string> = {
  drafts: 'the drafts folder',
  approved: 'the approved posts folder',
  published: 'the published posts folder',
}
/** The Providers by kind of work: the names the Engine knows, the default first, read from the
 * registries each time (a Provider registered at run time is among them). */
export const PROVIDERS: Record<string, string[]> = {}
for (const kind of Object.keys(REGISTRIES)) Object.defineProperty(PROVIDERS, kind, { get: () => registryNames(kind), enumerable: true })
/** How each kind of work is named to a person. */
export const KIND_TERMS: Record<string, string> = Object.fromEntries(Object.entries(REGISTRIES).map(([kind, registry]) => [kind, registry.term]))
/** The keys of [checks]. */
export const CHECK_KEYS = ['commands', 'after_render']
/** Engine models renamed in English: the old name stops with the new one, never guessed. */
export const RENAMED_MODELS: Record<string, string> = { spiegazione: 'explainer' }

/** What to say about a model still called by its old name. */
export function renamedModel(old: string): string {
  return `«${old}» is now «${RENAMED_MODELS[old]}»: rename it`
}

/** A post type: its default model and the command that writes its facts, if any. */
export interface PostType {
  model: string
  facts_command: string[] | null
}

/** The configuration, with the fields of ReelForge's Config in their order. */
export interface Config {
  root: string
  content: string
  renders: string
  examples: string
  brand: string
  drafts: string
  approved: string
  published: string
  page_type: string
  formats: string[]
  language: string
  post_types: Map<string, PostType>
  reference: string | null
  providers: Map<string, string>
  image_providers: string[]
  image_settings_of: Map<string, ProviderSettings>
  python_path: string[]
  preset: Preset
  checks: string[][]
  after_render_checks: string[][]
  account: string | null
  reader_test: PyDict | null
}

/** The three state folder names, in order. */
export function states(config: Config): [string, string, string] {
  return [config.drafts, config.approved, config.published]
}

/** The settings of the default Image Provider, only when it has some. */
export function imageSettings(config: Config): ProviderSettings | null {
  return config.image_settings_of.get(config.providers.get('images')!) ?? null
}

/** The reelforge.toml of `start` or of the first folder above it that has one. */
export function find(start: string): string {
  for (const folder of [start, ...parents(start)]) {
    if (isFile(join(folder, FILE))) return join(folder, FILE)
  }
  throw new ConfigError(
    `${FILE} is missing: it is not in ${start} nor in a folder above. Write it at the root of ` +
      'the project (reelforge/config.py has an example)',
  )
}

/** The configuration of the project that contains `start` (relative to `cwd`). */
export function load(start: string, cwd: string = start): Config {
  const file = find(resolve(start, cwd))
  let content: string
  try {
    content = readText(file)
  } catch (error) {
    throw new ConfigError(`${file}: cannot be read (${oserror(error, file)})`)
  }
  return parse(file, content)
}

/** The TOML tables of `content`, the text of `file`, parsed. */
export function parsedTables(file: string, content: string): PyDict {
  try {
    return loads(content)
  } catch (error) {
    if (error instanceof TOMLDecodeError) throw new ConfigError(`${file}: not valid TOML (${error.message})`)
    throw error
  }
}

/** The configuration written in `content` as if it were the text of `file`. */
export function parse(file: string, content: string): Config {
  const data = parsedTables(file, content)
  const root = parent(file)
  const text = (table: string, key: string, meaning: string): string => textOf(file, data.get(table), table, key, meaning)

  const folders = Object.fromEntries(Object.entries(FOLDERS).map(([key, meaning]) => [key, join(root, text('folders', key, meaning))]))
  const reference = (data.get('folders') as PyDict).get('reference')
  if (reference !== undefined && !filled(reference)) {
    throw new ConfigError(`${file}: folders.reference (the reference of the example projects), if present, is a non-empty string`)
  }
  const stateNames = Object.fromEntries(Object.entries(STATES).map(([key, meaning]) => [key, text('states', key, meaning)]))
  const seen = new Set<string>()
  for (const [key, name] of Object.entries(stateNames)) {
    if (baseName(name) !== name || name === '.' || name === '..') {
      throw new ConfigError(`${file}: states.${key} is «${name}», a folder name without «/»`)
    }
    if (seen.has(name)) throw new ConfigError(`${file}: states.${key} is «${name}», like a state before it`)
    seen.add(name)
  }
  const pageType = text('page', 'type', 'the page type')
  if (!pageTypes.names().includes(pageType)) {
    throw new ConfigError(`${file}: page.type is «${pageType}», but the engine can only make ${pageTypes.names().join(', ')}`)
  }
  const brandFile = join(folders.brand!, BRAND_FILE)
  let preset: Preset
  try {
    preset = pageTypes.resolved(pageType, override(brandFile))
  } catch (error) {
    if (error instanceof PresetError) throw new ConfigError(`${brandFile}: ${error.message}`)
    throw error
  }
  const language = text('page', 'language', 'the language of the posts')
  if (!isLanguage(language)) {
    throw new ConfigError(`${file}: page.language is «${language}», but the engine knows only ${CODES.join(', ')} (reelforge/language.py)`)
  }
  const page = data.get('page') as PyDict
  const formats = page.has('formats') ? page.get('formats') : [...preset.formats]
  if (!knownFormats(formats)) {
    throw new ConfigError(
      `${file}: page.formats (the formats usually produced), if present, is a list without repeats among ${FORMATS.join(', ')}`,
    )
  }
  const account = page.get('account')
  if (account !== undefined && !filled(account)) {
    throw new ConfigError(`${file}: page.account (the Instagram account of the page), if present, is a non-empty string`)
  }
  const declared = providers(file, data.has('providers') ? data.get('providers') : new Map())
  const imageProviders = declared.get('images')!
  const imageSettingsOf = new Map<string, ProviderSettings>()
  for (const name of imageProviders) {
    const settings = imageSettingsFor(file, data.get('images'), name)
    if (settings !== null) imageSettingsOf.set(name, settings)
  }
  const strippedAccount = account === undefined ? null : strip(account as string)
  return {
    root,
    content: folders.content!,
    renders: folders.renders!,
    examples: folders.examples!,
    brand: folders.brand!,
    drafts: stateNames.drafts!,
    approved: stateNames.approved!,
    published: stateNames.published!,
    page_type: pageType,
    formats: [...formats],
    language,
    post_types: postTypes(file, data.has('post_types') ? data.get('post_types') : new Map()),
    reference: reference !== undefined ? join(root, reference as string) : null,
    providers: new Map([...declared].map(([kind, names]) => [kind, names[0]!])),
    image_providers: imageProviders,
    image_settings_of: imageSettingsOf,
    python_path: pythonPath(file, data.get('python_path')),
    preset,
    checks: checks(file, data.get('checks')),
    after_render_checks: checks(file, data.get('checks'), 'after_render'),
    account: strippedAccount === null ? null : strippedAccount.startsWith('@') ? strippedAccount.slice(1) : strippedAccount,
    reader_test: readerTest(file, data.get('reader_test')),
  }
}

function readerTest(file: string, table: Py | undefined): PyDict | null {
  try {
    return readerSettings.declared(file, table)
  } catch (error) {
    if (error instanceof readerSettings.SettingsError) throw new ConfigError(error.message)
    throw error
  }
}

/** The [preset] table of the brand pack `file`, as written; a missing or broken brand.toml is for
 * the brand pack to report: here, none. */
function override(file: string): Py | undefined {
  let data: PyDict
  try {
    data = loads(readText(file))
  } catch (error) {
    if (error instanceof TOMLDecodeError || (error as NodeJS.ErrnoException).code) return null
    throw error
  }
  return data.get('preset') ?? null
}

/** The folders of python_path, relative to the config, each one existing; none without it. */
function pythonPath(file: string, value: Py | undefined): string[] {
  if (value === undefined) return []
  if (!isList(value) || !value.every(filled)) {
    throw new ConfigError(
      `${file}: python_path (the folders of the brand pack modules), if present, is a list of folders relative to the config, non-empty strings`,
    )
  }
  const folders = value.map((name) => join(parent(file), name))
  value.forEach((name, index) => {
    if (!isDir(folders[index]!)) {
      throw new ConfigError(`${file}: python_path has «${name}», a folder that does not exist (${folders[index]})`)
    }
  })
  return folders
}

/** The non-empty string `key` of the table `where` (`section`, if it is a table). */
function textOf(file: string, section: Py | undefined, where: string, key: string, meaning: string): string {
  const value = isDict(section) ? section.get(key) : undefined
  if (!filled(value)) throw new ConfigError(`${file}: ${where}.${key} is missing (${meaning}), a non-empty string`)
  return value
}

/** The settings of the Image Provider `name` from its section [images.<name>]; null if its
 * adapter declares none. */
function imageSettingsFor(file: string, table: Py | undefined, name: string): ProviderSettings | null {
  const settings = schema('images', name)
  if (settings === null) return null
  const where = `images.${name}`
  const section = isDict(table) ? table.get(name) : undefined
  if (!isDict(section)) {
    const required = joined(requiredSettings(settings).map((key) => key.name))
    throw new ConfigError(
      `${file}: ${where} is missing (the settings of the ${KIND_TERMS.images} chosen in providers.images), a table with ${required}`,
    )
  }
  const [absent, wrong] = settingProblems(settings, section)
  for (const key of settings) {
    if (absent.includes(key) || (wrong.includes(key) && key.required)) {
      throw new ConfigError(`${file}: ${where}.${key.name} is missing (${key.what}), a non-empty string`)
    }
    if (wrong.includes(key)) throw new ConfigError(`${file}: ${where}.${key.name} (${key.what}), if present, is a non-empty string`)
  }
  return Object.fromEntries(settings.map((key) => [key.name, (section.get(key.name) as string | undefined) ?? null]))
}

/** Why `name` cannot be the Provider of `kind`; null if it can. */
export function providerProblem(kind: string, name: Py | undefined): string | null {
  if (!Object.hasOwn(PROVIDERS, kind)) return `providers.${kind} is not a kind of Provider: the kinds are ${Object.keys(PROVIDERS).join(', ')}`
  const names = PROVIDERS[kind]!
  if (!within(name, names)) return `providers.${kind} is «${str(name)}», but the engine knows only ${names.join(', ')}`
  return null
}

/** The Providers `value` declares for `kind`: one name, or for images a non-empty list of names
 * without repeats, in order of preference. */
export function providerNames(kind: string, value: Py): string[] {
  let names: Py[] = [value]
  if (kind === 'images' && isList(value)) {
    if (value.length === 0 || new Set(value.map(str)).size !== value.length || !value.every((name) => typeof name === 'string')) {
      throw new ConfigError(
        `providers.images is one name or a list of names without repeats, in order of preference, among ${PROVIDERS.images!.join(', ')}`,
      )
    }
    names = value
  }
  for (const name of names) {
    const problem = providerProblem(kind, name)
    if (problem) throw new ConfigError(problem)
  }
  return names as string[]
}

/** The Providers of every kind of work, in the order of PROVIDERS: those `chosen` gives, else the
 * default. */
export function declaredProviders(chosen: PyDict): Map<string, string[]> {
  const declared = new Map([...chosen].map(([kind, value]) => [kind, providerNames(kind, value)]))
  return new Map(Object.entries(PROVIDERS).map(([kind, names]) => [kind, declared.get(kind) ?? [names[0]!]]))
}

/** The Provider of every kind of work, the first of each kind. */
export function providerTable(chosen: PyDict): Map<string, string> {
  return new Map([...declaredProviders(chosen)].map(([kind, names]) => [kind, names[0]!]))
}

function providers(file: string, table: Py | undefined): Map<string, string[]> {
  if (!isDict(table)) {
    throw new ConfigError(`${file}: providers is a table of Providers by kind: the kinds are ${Object.keys(PROVIDERS).join(', ')}`)
  }
  try {
    return declaredProviders(table)
  } catch (error) {
    if (error instanceof ConfigError) throw new ConfigError(`${file}: ${error.message}`)
    throw error
  }
}

/** The post types of [post_types], in the order of the file. */
function postTypes(file: string, table: Py | undefined): Map<string, PostType> {
  if (!isDict(table)) throw new ConfigError(`${file}: post_types is a table of post types`)
  const types = new Map<string, PostType>()
  for (const [key, declared] of table) {
    const where = `post_types.${key}`
    if (!isDict(declared)) throw new ConfigError(`${file}: ${where} is a table with model and, optionally, facts_command`)
    const model = declared.get('model')
    if (!filled(model)) throw new ConfigError(`${file}: ${where}.model is missing (the default model), a string`)
    if (Object.hasOwn(RENAMED_MODELS, model)) throw new ConfigError(`${file}: ${where}.model ${renamedModel(model)}`)
    let command = declared.get('facts_command')
    if (typeof command === 'string') {
      try {
        command = split(command)
      } catch (error) {
        // shlex.split's ValueError: ReelForge stops there with a traceback.
        throw new ConfigError(`${file}: ${where}.facts_command: ${(error as Error).message}`)
      }
    }
    if (command !== undefined && (!isList(command) || command.length === 0 || command.some((part) => typeof part !== 'string' || part === ''))) {
      throw new ConfigError(`${file}: ${where}.facts_command (the source of the facts) is a non-empty command, a list of strings or a string`)
    }
    types.set(key, { model, facts_command: command === undefined ? null : [...(command as string[])] })
  }
  return types
}

/** The project check commands under `key` of [checks]. */
function checks(file: string, table: Py | undefined, key = 'commands'): string[][] {
  if (table === undefined) return []
  if (!isDict(table)) throw new ConfigError(`${file}: checks is a table with commands, a list of check commands`)
  for (const known of table.keys()) {
    if (!CHECK_KEYS.includes(known)) throw new ConfigError(`${file}: checks.${known} is not a key of [checks] (only ${CHECK_KEYS.join(', ')})`)
  }
  const commands = table.get(key)
  if (commands === undefined) return []
  if (!isList(commands)) {
    throw new ConfigError(
      `${file}: checks.${key} (the project check commands) is a list of commands, each a non-empty list of non-empty strings`,
    )
  }
  return commands.map((command, index) => {
    if (!isList(command) || command.length === 0 || !command.every(filled)) {
      throw new ConfigError(
        `${file}: checks.${key}[${index}] is not a valid check command: each command is a non-empty list of non-empty strings`,
      )
    }
    return [...(command as string[])]
  })
}
