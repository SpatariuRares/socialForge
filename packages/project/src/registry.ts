/**
 * One registry per kind of Provider, the kinds of `[providers]` of reelforge.toml: the adapters
 * the Engine knows for that kind, by name, in order (the first is the default), each with the
 * settings of its section [<kind>.<name>], none if it has none (ReelForge's registry.py). The
 * loading of reelforge.toml, init and `provider set` accept the names and require the settings
 * through here.
 *
 * The adapters themselves (the Image, Speech and Transcription Providers of
 * `@social-forge/media-gen`, the Renderer of ReelForge's renderer.py) live outside this package:
 * only their names and the shape of their settings are here. The tables below are the defaults;
 * `register` adds a Provider at run time, as ReelForge's registries read its adapters each time,
 * and the loading of reelforge.toml, init and `provider set` accept it from then on.
 */

import { filled, type Py, type PyDict } from './py.ts'

/** One setting of a section: its name, what it is (for the line that says it is missing or
 * wrong), how info names it if not by its name, and whether a section must have it. */
export interface Setting {
  name: string
  what: string
  label?: string
  required: boolean
}

/** The settings of the openai-compatible Image Provider, [images.openai-compatible]: its server,
 * its model, the name of the variable with its key (never the key) and the size of the images
 * (None: the server picks). Each one is a string. */
export const IMAGE_SETTINGS: Setting[] = [
  { name: 'url', what: 'the address of the server, without /v1', required: true },
  { name: 'model', what: 'the image model of the server', required: true },
  { name: 'key_env', what: 'the name of the variable with the key', label: 'key in', required: true },
  { name: 'size', what: 'the size of the images, like 1024x1024', required: false },
]

/** The settings of an Image Provider as read from its section [images.<name>]: every setting its
 * adapter declares, in their order, null when unset. */
export type ProviderSettings = Record<string, string | null>

/** The settings of the openai-compatible Image Provider, as read. */
export interface ImageSettings extends ProviderSettings {
  url: string
  model: string
  key_env: string
  size: string | null
}

/** The Providers of one kind of work: how it is named to a person and its adapters by name, each
 * with its settings (null: none). */
export interface Registry {
  term: string
  adapters: Map<string, Setting[] | null>
}

/** The required settings of each Speech Provider in its section of the brand pack voice file. */
export const VOICE_SECTIONS: Record<string, Record<string, string>> = {
  elevenlabs: { voice_id: 'the id of the voice at ElevenLabs (My Voices, or the API)' },
  'openai-compatible': {
    url: 'the address of the server, without /v1',
    voice: 'the name of the voice on the server',
    model: 'the Speech Model of the server',
  },
}
/** The required settings of each Transcription Provider in its section [check.<name>]. */
export const TRANSCRIPTION_SECTIONS: Record<string, Record<string, string>> = { 'openai-compatible': {} }

const declared = (sections: Record<string, unknown>): Map<string, null> => new Map(Object.keys(sections).map((name) => [name, null]))

export const REGISTRIES: Record<string, Registry> = {
  speech: { term: 'Speech Provider', adapters: declared(VOICE_SECTIONS) },
  transcription: { term: 'Transcription Provider', adapters: declared(TRANSCRIPTION_SECTIONS) },
  images: {
    term: 'Image Provider',
    adapters: new Map<string, Setting[] | null>([
      ['codex', null],
      ['openai-compatible', IMAGE_SETTINGS],
      ['agy', null],
    ]),
  },
  renderer: { term: 'Renderer', adapters: new Map([['hyperframes', null]]) },
}

/** What a Provider brings to the registry of its kind: for images and renderer the settings of
 * its section [<kind>.<name>] of reelforge.toml (null: none); for speech and transcription the
 * required settings of its section in the brand pack voice file, each with what it is. */
export interface Registration {
  settings?: Setting[] | null
  section?: Record<string, string>
}

/** Adds the Provider `name` to the registry of `kind`, after the known ones; returns the function
 * that takes it out again. A name already known stops: a registry never replaces an adapter. */
export function register(kind: string, name: string, registration: Registration = {}): () => void {
  const registry = REGISTRIES[kind]
  if (!registry) throw new Error(`${kind} is not a kind of Provider: the kinds are ${KINDS.join(', ')}`)
  if (registry.adapters.has(name)) throw new Error(`${registry.term} «${name}» is already registered`)
  const sections = kind === 'speech' ? VOICE_SECTIONS : kind === 'transcription' ? TRANSCRIPTION_SECTIONS : null
  if (sections) {
    sections[name] = { ...(registration.section ?? {}) }
    registry.adapters.set(name, null)
  } else {
    registry.adapters.set(name, registration.settings ?? null)
  }
  return () => {
    registry.adapters.delete(name)
    if (sections) delete sections[name]
  }
}

/** The kinds of work, in order. */
export const KINDS = Object.keys(REGISTRIES)

/** The names the Engine knows for `kind`, the default first. */
export function names(kind: string): string[] {
  return [...REGISTRIES[kind]!.adapters.keys()]
}

/** The settings of the Provider `name` of `kind`; null if it has none. */
export function schema(kind: string, name: Py | undefined): Setting[] | null {
  return typeof name === 'string' ? (REGISTRIES[kind]?.adapters.get(name) ?? null) : null
}

/** The Providers of `kind` that have settings, by name. */
export function withSettings(kind: string): Map<string, Setting[]> {
  const found = new Map<string, Setting[]>()
  for (const [name, settings] of REGISTRIES[kind]!.adapters) if (settings) found.set(name, settings)
  return found
}

/** The settings a section must have: those without a default. */
export function requiredSettings(settings: Setting[]): Setting[] {
  return settings.filter((setting) => setting.required)
}

/** What the Engine refuses in `section`, in the order of `settings`: the required ones absent,
 * and the ones present whose value is not a non-empty string. */
export function settingProblems(settings: Setting[], section: PyDict): [Setting[], Setting[]] {
  const absent = requiredSettings(settings).filter((key) => (section.get(key.name) ?? null) === null)
  const wrong = settings.filter((key) => (section.get(key.name) ?? null) !== null && !filled(section.get(key.name)))
  return [absent, wrong]
}

/** «a», «a and b», «a, b and c»: the lines that name several keys. */
export function joined(items: string[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items.join(' and ')
}

/** The settings `keys`, each with what it is: «url (the address of the server…) and …». */
export function described(keys: Setting[]): string {
  return joined(keys.map((key) => `${key.name} (${key.what})`))
}

/** The section the brand pack voice file needs for the Speech Provider `name`. */
export function voiceFileSection(name: string): string {
  const keys = Object.entries(VOICE_SECTIONS[name]!).map(([key, what]) => `${key} (${what})`)
  return (
    'the brand pack voice file, the speech_voice key of [knowledge] in brand.toml, needs the ' +
    `section [${name}] with ${joined(keys)}`
  )
}
