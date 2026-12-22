/**
 * The settings of the presenter's voice (ReelForge's skills/voice/scripts/speech_settings.py):
 * the file of the `speech_voice` key of the brand pack `[knowledge]` table. The file is TOML;
 * speech-voice.toml of this package is the template with every field. Without the key, the file
 * or a required field the command stops with the reason: it never guesses a voice.
 *
 * The project is read in-process, as `forge-project info --json` describes it (ReelForge ran
 * `reelforge info --json`). The Speech Provider is the project's (`providers.speech`), its settings
 * in the section of its name with the fields of its adapter (registry.ts); the Transcription
 * Provider that checks the takes is the project's too, with its settings in `[check.<provider>]`
 * and the spellings it may write in `[check.same]`. The check is optional.
 *
 * The Script Guide says how to write the script for the provider and its model, and whether the
 * model performs the tags (the `tags` flag of its front matter). The shipped ones are in
 * guides/<provider>/<model>.md of this package, or default.md; the provider's section may name the
 * brand pack's own with `script_guide`, relative to the voice file.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brandTexts, info, py, pyjson, pypath, toml, type Brand, type Config } from '../../project/index.ts'
import { MediaGenError } from '../../images/errors.ts'
import { SPEECH_PROVIDERS, TRANSCRIPTION_PROVIDERS, type SpeechProvider, type TranscriptionProvider, type VoiceField, type VoiceSettings } from '../../images/registry.ts'
import { ELEVENLABS_FIELDS } from './speech-providers.ts'

export const KEY = 'speech_voice'
const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
export const TEMPLATE = join(PACKAGE, 'speech-voice.toml')
/** The Script Guides shipped with the adapters: <provider>/<model>.md, or <provider>/default.md. */
export const GUIDES = join(PACKAGE, 'guides')
/** The names of the files written in the voices folder of a post; `[files]` may rename them. */
export const NAMES: Record<string, string> = {
  script: 'script.json',
  voice: 'voice',
  timings: 'timings.json',
  line: 'line',
  takes: 'takes',
  trial: 'trial',
}

/** The project or its voice settings are missing or wrong: the message says what to do. */
export class SettingsError extends MediaGenError {}

/** The settings of ElevenLabs were top-level before the sections: they are not read there. */
export const TOP_LEVEL = ELEVENLABS_FIELDS.map((field) => field.name)
/** The settings of the check were directly in [check] before its sections. */
export const FLAT_CHECK = ['url', 'model', 'key_env']

export interface Check {
  transcription: TranscriptionProvider
  /** Its settings; without a url the check is skipped. */
  settings: VoiceSettings
  same: Map<string, string>
  words: boolean
}

export interface Guide {
  path: string
  performed: boolean
}

export interface Voice {
  file: string
  root: string
  name: string
  language: string
  speech: SpeechProvider
  speechSettings: VoiceSettings
  guide: Guide
  /** Integers as TOML reads them (a bool is an int to Python). */
  seeds: Array<bigint | boolean>
  passRatio: number
  design: py.Py | undefined
  /** What the settings declare; undefined: nothing is declared. */
  synthetic: py.Py | undefined
  aiDisclosure: string | null
  check: Check
  names: Record<string, string>
}

/** The project as `info --json` describes it, as a parsed JSON object. */
export function project(config: Config, pack: Brand): py.PyDict {
  let texts: brandTexts.Texts
  try {
    texts = brandTexts.load(config.brand)
  } catch (error) {
    if (error instanceof brandTexts.BrandError) throw new SettingsError(error.message)
    throw error
  }
  return pyjson.loads(info.json(info.describe(config, pack, texts))) as py.PyDict
}

const dict = (value: py.Py | undefined): py.PyDict => (py.isDict(value) ? value : new Map())

function text(data: py.PyDict, key: string, where: string, what: string, section: string | null = null): string {
  const value = data.get(key)
  const name = section ? `[${section}] ${key}` : key
  if (typeof value !== 'string' || !py.strip(value)) throw new SettingsError(`${where}: ${name} is missing: ${what}`)
  if (py.strip(value).startsWith('<')) throw new SettingsError(`${where}: ${name} is still the template's placeholder: ${what}`)
  return py.strip(value)
}

/** The settings of a section: the required fields, and the optional ones the section has. */
function withSettings(fields: VoiceField[], section: py.PyDict, file: string, name: string): VoiceSettings {
  const found: VoiceSettings = {}
  for (const field of fields) {
    if (!('default' in field) || section.has(field.name)) found[field.name] = text(section, field.name, file, field.what, name)
    else found[field.name] = field.default ?? null
  }
  return found
}

/** The defaults of a provider's fields: a Transcription Provider without its url. */
function defaultsOf(fields: VoiceField[]): VoiceSettings {
  return Object.fromEntries(fields.map((field) => [field.name, field.default ?? null]))
}

function providerOf<T>(found: py.PyDict, kind: string, adapters: Map<string, T>, fallback: string): string {
  const declared = dict(found.get('providers')).get(kind) ?? fallback
  const name = py.str(declared)
  if (typeof declared !== 'string' || !adapters.has(name)) {
    throw new SettingsError(`providers.${kind} is «${name}», but the voice skill knows only ${[...adapters.keys()].join(', ')}`)
  }
  return name
}

function checkOf(data: py.PyDict, name: string, file: string): Check {
  const check = dict(data.get('check'))
  const flat = FLAT_CHECK.filter((key) => check.has(key))
  if (flat.length) {
    throw new SettingsError(`${file}: ${flat.join(', ')} directly in [check]: move them under [check.${name}], the section of the Transcription Provider of the project`)
  }
  const section = check.has(name) ? check.get(name) : new Map()
  if (!py.isDict(section)) {
    throw new SettingsError(`${file}: [check.${name}] is not a table: the settings of the Transcription Provider ${name} (providers.transcription of reelforge.toml)`)
  }
  const adapter = TRANSCRIPTION_PROVIDERS.get(name)!
  const url = section.get('url')
  const settings = url === undefined || url === null || (typeof url === 'string' && !py.strip(url)) ? defaultsOf(adapter.fields) : withSettings(adapter.fields, section, file, `check.${name}`)
  const words = check.has('words') ? check.get('words') : true
  if (typeof words !== 'boolean') throw new SettingsError(`${file}: [check] words is true or false: whether the Transcription Provider also times the words of voice.wav`)
  const same = new Map<string, string>([...dict(check.get('same'))].map(([variant, word]) => [variant, py.str(word)]))
  return { transcription: adapter, settings, same, words }
}

function moved(data: py.PyDict, name: string, file: string): void {
  const found = [...data.keys()].filter((key) => TOP_LEVEL.includes(key))
  if (!found.length) return
  const known = new Set(SPEECH_PROVIDERS.get(name)!.fields.map((field) => field.name))
  const ours = found.filter((key) => known.has(key))
  const others = found.filter((key) => !known.has(key))
  const said: string[] = []
  if (ours.length) said.push(`move ${ours.join(', ')} under [${name}], the section of the ${name} settings`)
  if (others.length) said.push(`${others.join(', ')} ${others.length === 1 ? 'is not a setting' : 'are not settings'} of ${name}`)
  throw new SettingsError(`${file}: ${found.join(', ')} at the top level: ${said.join('; ')}`)
}

function guideOf(data: py.PyDict, name: string, model: string, file: string): Guide {
  const section = dict(data.get(name))
  let path: string
  if (section.has('script_guide')) {
    const what = "the brand pack's Script Guide, relative to the voice file"
    path = pypath.join(pypath.parent(file), text(section, 'script_guide', file, what, name))
    if (!pypath.isFile(path)) throw new SettingsError(`${file}: [${name}] script_guide ${path} does not exist: ${what}`)
  } else {
    path = pypath.join(GUIDES, name, `${model}.md`)
    if (!pypath.isFile(path)) path = pypath.join(GUIDES, name, 'default.md')
  }
  return { path, performed: performed(path) }
}

/** Whether the model performs the tags, from the `tags` flag of the front matter of a guide. */
export function performed(path: string): boolean {
  let content: string
  try {
    content = readFileSync(path, 'utf8')
  } catch (error) {
    throw new SettingsError(py.oserror(error, path))
  }
  const lines = py.splitlines(content).map(py.strip)
  const close = lines.indexOf('---', 1)
  const head = lines[0] === '---' && close > 0 ? lines.slice(1, close) : []
  const flags = new Map<string, string>()
  for (const line of head) {
    const at = line.indexOf(':')
    if (at >= 0) flags.set(line.slice(0, at), line.slice(at + 1))
  }
  const tags = py.strip(flags.get('tags') ?? '')
  if (tags !== 'performed' && tags !== 'none') {
    throw new SettingsError(`${path}: the front matter needs \`tags: performed\` (the model performs the tags) or \`tags: none\` (they are taken out of the text)`)
  }
  return tags === 'performed'
}

/** The voice of the project described by `found` (project()). */
export function load(found: py.PyDict): Voice {
  const entry = dict(found.get('knowledge')).get(KEY)
  const brandFile = py.str(dict(found.get('brand')).get('file') ?? 'brand.toml')
  if (entry === undefined) throw new SettingsError(`no voice declared: add \`${KEY} = "<file>"\` to the [knowledge] table of ${brandFile} (template: ${TEMPLATE})`)
  const file = py.str(dict(entry).get('path'))
  if (!py.truthy(dict(entry).get('exists')) || !pypath.isFile(file)) throw new SettingsError(`knowledge.${KEY}: ${file} does not exist (template: ${TEMPLATE})`)
  let data: py.PyDict
  try {
    data = toml.loads(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error instanceof toml.TOMLDecodeError) throw new SettingsError(`${file}: not TOML (${error.message})`)
    throw error
  }
  const speechName = providerOf(found, 'speech', SPEECH_PROVIDERS, 'elevenlabs')
  const transcriptionName = providerOf(found, 'transcription', TRANSCRIPTION_PROVIDERS, 'openai-compatible')
  moved(data, speechName, file)
  const section = data.get(speechName)
  if (!py.isDict(section)) {
    throw new SettingsError(`${file}: [${speechName}] is missing: the settings of the Speech Provider ${speechName} (providers.speech of reelforge.toml)`)
  }
  const speech = SPEECH_PROVIDERS.get(speechName)!
  const speechSettings = withSettings(speech.fields, section, file, speechName)
  let aiDisclosure: string | null = null
  if (data.has('ai_disclosure')) aiDisclosure = text(data, 'ai_disclosure', file, 'the caption line that says the voice is AI, or no key to turn the check off')
  const names = dict(data.get('files'))
  const unknown = [...names.keys()].filter((key) => !Object.hasOwn(NAMES, key))
  if (unknown.length) {
    throw new SettingsError(`${file}: [files] has unknown names ${py.repr(py.sorted(new Set(unknown)))}: ${py.repr(Object.keys(NAMES))}`)
  }
  const seeds = data.has('seeds') ? data.get('seeds') : [7n, 11n, 23n]
  const list = py.isList(seeds) ? seeds : null
  if (!list || !list.length || !list.every((seed) => typeof seed === 'bigint' || typeof seed === 'boolean')) {
    throw new SettingsError(`${file}: seeds is a non-empty list of integers`)
  }
  const language = data.get('language')
  return {
    file,
    root: py.str(found.get('root')),
    name: text(data, 'name', file, 'the name of the voice, as the provider shows it'),
    aiDisclosure,
    language: py.truthy(language) ? py.str(language) : py.str(dict(found.get('page')).get('language')),
    speech,
    speechSettings,
    guide: guideOf(data, speechName, speechSettings.model!, file),
    seeds: list as Array<bigint | boolean>,
    passRatio: data.has('pass_ratio') ? floatOf(data.get('pass_ratio')!, file) : 0.93,
    design: data.get('design'),
    synthetic: data.get('synthetic'),
    check: checkOf(data, transcriptionName, file),
    names: { ...NAMES, ...Object.fromEntries([...names].map(([key, value]) => [key, py.str(value)])) },
  }
}

/** float(value) of a TOML value. */
function floatOf(value: py.Py, file: string): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string' && py.strip(value) !== '' && !Number.isNaN(Number(py.strip(value)))) return Number(py.strip(value))
  throw new SettingsError(`${file}: pass_ratio is a number`)
}
