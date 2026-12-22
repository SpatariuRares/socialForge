/**
 * The registry of the Providers that make media: the Image Providers (`providers.images` of
 * reelforge.toml), the Speech Providers (`providers.speech`) and the Transcription Providers
 * (`providers.transcription`), each an adapter by name. The defaults are the adapters of the
 * names packages/project knows (its registry.ts): codex, openai-compatible and agy for images,
 * elevenlabs and openai-compatible for speech, openai-compatible for transcription, in that order.
 *
 * `register(provider)` adds one: it joins the adapters here and its name and settings join the
 * registry of packages/project, so reelforge.toml loading, `forge-project init` and
 * `forge-project provider set` accept it, and an Image Provider's [images.<name>] section or a
 * Speech Provider's section of the voice file is required as declared. It returns the function
 * that takes it out again.
 */

import { registry as projectRegistry, type registry as RegistryTypes } from '@social-forge/project'
import type { Context } from './context.ts'
import type { HttpRequest } from './http.ts'

export type Setting = RegistryTypes.Setting
export type Settings = Record<string, string | null>

/** One image to draw: the prompt, the reference images (paths, relative to `cwd` or absolute),
 * the file name without `.png`, the settings of [images.<name>] (null without), the project root,
 * where its keys are, and the folder the command runs in. */
export interface DrawJob {
  prompt: string
  references: string[]
  name: string
  settings: Settings | null
  root: string
  cwd: string
}

export interface ImageProvider {
  kind: 'images'
  /** Its name in providers.images. */
  name: string
  /** The settings of its section [images.<name>]; null: none. */
  settings: Setting[] | null
  /** The PNG of the image; stops with one line (MediaGenError) if it cannot draw it. */
  draw(job: DrawJob, context: Context): Promise<Uint8Array>
}

/** One setting of a section of the voice file: its name, what it is, and its default (absent:
 * required). */
export interface VoiceField {
  name: string
  what: string
  default?: string | null
}

/** The settings of a voice Provider, as read from its section: every field, null when unset. */
export interface VoiceSettings {
  [field: string]: string | null
}

export interface SpeechProvider {
  kind: 'speech'
  name: string
  /** The path of its API, in every message about it. */
  endpoint: string
  /** The settings of its section [<name>] of the voice file, in order; `model` and `key_env`
   * are among them. */
  fields: VoiceField[]
  /** The request for one block of the script, with the key (null if its settings name no
   * variable). */
  request(settings: VoiceSettings, text: string, seed: bigint | boolean, language: string, key: string | null): HttpRequest
}

/** A take or the whole voice sent to a Transcription Provider. */
export interface Audio {
  filename: string
  data: Uint8Array
}

export interface TranscriptionProvider {
  kind: 'transcription'
  name: string
  endpoint: string
  /** The settings of [check.<name>], in order; `url` and `key_env` are among them. */
  fields: VoiceField[]
  request(settings: VoiceSettings, audio: Audio, language: string, key: string | null): HttpRequest
  /** What it heard, as plain text, from its answer. */
  text(answer: Uint8Array): string
  /** The request for the word timings of the whole voice; absent if it cannot time words. */
  wordsRequest?(settings: VoiceSettings, audio: Audio, language: string, key: string | null): HttpRequest
  /** The timed words of its answer, {word, start, end} in seconds; null if it has none. */
  words?(answer: Uint8Array): Array<{ word: string; start: number; end: number }> | null
}

export type Provider = ImageProvider | SpeechProvider | TranscriptionProvider

export const IMAGE_PROVIDERS = new Map<string, ImageProvider>()
export const SPEECH_PROVIDERS = new Map<string, SpeechProvider>()
export const TRANSCRIPTION_PROVIDERS = new Map<string, TranscriptionProvider>()

function table(kind: Provider['kind']): Map<string, Provider> {
  return (kind === 'images' ? IMAGE_PROVIDERS : kind === 'speech' ? SPEECH_PROVIDERS : TRANSCRIPTION_PROVIDERS) as Map<string, Provider>
}

/** The required settings of a voice Provider, for the voice file section of packages/project. */
const section = (fields: VoiceField[]): Record<string, string> =>
  Object.fromEntries(fields.filter((field) => !('default' in field)).map((field) => [field.name, field.what]))

/** Adds `provider` to the registry of its kind, and its name and settings to packages/project's;
 * returns the function that takes both out. A name already registered stops. */
export function register(provider: Provider): () => void {
  const adapters = table(provider.kind)
  if (adapters.has(provider.name)) throw new Error(`the ${provider.kind} Provider «${provider.name}» is already registered`)
  const undo = projectRegistry.register(
    provider.kind,
    provider.name,
    provider.kind === 'images' ? { settings: provider.settings } : { section: section(provider.fields) },
  )
  adapters.set(provider.name, provider)
  return () => {
    adapters.delete(provider.name)
    undo()
  }
}

/** The defaults: the adapters of the names packages/project knows, in its order. Their names are
 * already in its registry: only the adapters are added here. */
export function defaults(providers: Provider[]): void {
  for (const provider of providers) {
    const names = projectRegistry.names(provider.kind)
    if (!names.includes(provider.name)) throw new Error(`packages/project does not know the ${provider.kind} Provider «${provider.name}»`)
    table(provider.kind).set(provider.name, provider)
  }
}
