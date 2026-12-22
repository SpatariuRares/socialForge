/**
 * The providers of the voice (ReelForge's skills/voice/scripts/speech_providers.py): the project's
 * Speech Provider makes it (`speech`, with its adapter in the registry), its Transcription Provider
 * checks it (`transcribe`). The keys come from the credential store, the environment or the local
 * environment files of the project (credentials.ts); their value is never printed, and every
 * message names only the variable.
 */

import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { py, pyjson } from '../../project/index.ts'
import { round } from '../../util/pyformat.ts'
import type { Context } from '../../images/context.ts'
import { secret } from '../../images/credentials.ts'
import { MediaGenError } from '../../images/errors.ts'
import { decodeReplace, HttpFailure, send, type HttpRequest } from '../../images/http.ts'
import { multipart } from '../../images/multipart.ts'
import type { Audio, SpeechProvider, TranscriptionProvider, VoiceField, VoiceSettings } from '../../images/registry.ts'
import type { Voice } from './speech-settings.ts'

export const ELEVENLABS = 'https://api.elevenlabs.io'
/** Rate limits and server errors are retried, with growing waits; the rest are not. */
export const RETRY_STATUS = new Set([429, 500, 502, 503, 504])
export const WAITS = [2, 8]
const TAG = /\[[^\]]*\]/g

/** The Transcription Provider does not answer (no url, no key, an error or a timeout): the check
 * is skipped, and the audio already paid to the Speech Provider is not lost. */
export class Unavailable extends Error {}

/** A provider did not answer a request: the problem in words, and its HTTP status if any. */
export class Failed extends Error {
  readonly status: number | null
  constructor(
    problem: string,
    status: number | null = null,
  ) {
    super(problem)
    this.status = status
  }
}

/** The text that is said, without the tags in brackets. */
export function spoken(text: string): string {
  return text.replace(TAG, ' ').split(/[\s\u001c-\u001f\u0085]+/u).filter(Boolean).join(' ')
}

/** The provider and its API, at the start of every message about it. */
export const where = (provider: { name: string; endpoint: string }): string => `${provider.name} ${provider.endpoint}`

const json = (value: Map<string, py.Py>): Uint8Array => Buffer.from(py.dumps(value, undefined, true), 'utf8')

/** A seed as JSON: an int (a bool, as Python's json writes a bool). */
const seedValue = (seed: bigint | boolean): py.Py => seed

export const ELEVENLABS_FIELDS: VoiceField[] = [
  { name: 'model', what: 'the Speech Model at ElevenLabs (eleven_v3 performs the [tags])', default: 'eleven_v3' },
  { name: 'key_env', what: 'the name of the variable with the ElevenLabs key', default: 'ELEVENLABS_API_KEY' },
  { name: 'voice_id', what: 'the id of the voice at ElevenLabs (My Voices, or the API)' },
  { name: 'output_format', what: 'the audio format at ElevenLabs (mp3_44100_128 on the free plan)', default: 'mp3_44100_128' },
]

/** The voice at ElevenLabs (`POST /v1/text-to-speech/{voice_id}`): the seed picks a take. */
export const elevenlabs: SpeechProvider = {
  kind: 'speech',
  name: 'elevenlabs',
  endpoint: '/v1/text-to-speech',
  fields: ELEVENLABS_FIELDS,
  request(settings, text, seed, language, key) {
    return {
      url: `${ELEVENLABS}/v1/text-to-speech/${settings.voice_id}?output_format=${settings.output_format}`,
      method: 'POST',
      headers: { 'xi-api-key': key ?? '', 'Content-Type': 'application/json' },
      body: json(
        new Map<string, py.Py>([
          ['text', text],
          ['model_id', settings.model!],
          ['language_code', language],
          ['seed', seedValue(seed)],
        ]),
      ),
    }
  },
}

/** The voice behind an OpenAI-compatible speech API (`POST <url>/v1/audio/speech`), with a
 * bearer key only if the settings name one. The API has no seed: every attempt is a new take,
 * and the seed only names its file. */
export const openaiCompatibleSpeech: SpeechProvider = {
  kind: 'speech',
  name: 'openai-compatible',
  endpoint: '/v1/audio/speech',
  fields: [
    { name: 'model', what: 'the Speech Model of the server' },
    { name: 'key_env', what: 'the name of the variable with its bearer key, if it wants one', default: null },
    { name: 'url', what: 'the address of the server, without /v1' },
    { name: 'voice', what: 'the name of the voice on the server' },
  ],
  request(settings, text, _seed, _language, key) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (key) headers.Authorization = 'Bearer ' + key
    return {
      url: settings.url!.replace(/\/+$/, '') + '/v1/audio/speech',
      method: 'POST',
      headers,
      body: json(
        new Map<string, py.Py>([
          ['model', settings.model!],
          ['voice', settings.voice!],
          ['input', text],
          ['response_format', 'mp3'],
        ]),
      ),
    }
  },
}

/** The form of a take, as speech_providers._multipart builds it. */
function form(fields: Array<[string, string]>, audio: Audio): [Uint8Array, string] {
  return multipart(fields, [{ field: 'file', filename: audio.filename, type: 'application/octet-stream', data: audio.data }])
}

function transcriptionRequest(settings: VoiceSettings, audio: Audio, fields: Array<[string, string]>, key: string | null): HttpRequest {
  const headers: Record<string, string> = {}
  if (key) headers.Authorization = 'Bearer ' + key
  const [body, type] = form(fields, audio)
  headers['Content-Type'] = type
  return { url: settings.url!.replace(/\/+$/, '') + '/v1/audio/transcriptions', method: 'POST', headers, body }
}

/** A server with an OpenAI-compatible transcription API (`POST <url>/v1/audio/transcriptions`),
 * for example a server running Whisper. */
export const openaiCompatibleTranscription: TranscriptionProvider = {
  kind: 'transcription',
  name: 'openai-compatible',
  endpoint: '/v1/audio/transcriptions',
  fields: [
    { name: 'url', what: 'the address of the server, without /v1; without it, no check', default: null },
    { name: 'key_env', what: 'the name of the variable with its bearer key, if it wants one', default: null },
    { name: 'model', what: 'the transcription model of the server', default: 'small' },
  ],
  request(settings, audio, language, key) {
    return transcriptionRequest(
      settings,
      audio,
      [
        ['model', settings.model!],
        ['language', language],
        ['response_format', 'json'],
      ],
      key,
    )
  },
  text(answer) {
    const data = pyjson.loads(new TextDecoder('utf-8', { fatal: true }).decode(answer))
    const text = py.isDict(data) ? (data.get('text') ?? '') : undefined
    if (text === undefined) throw new MediaGenError(`'${typeof data}' object has no attribute 'get'`)
    return py.strip(py.str(text))
  },
  wordsRequest(settings, audio, language, key) {
    return transcriptionRequest(
      settings,
      audio,
      [
        ['model', settings.model!],
        ['language', language],
        ['response_format', 'verbose_json'],
        ['timestamp_granularities[]', 'word'],
      ],
      key,
    )
  },
  words(answer) {
    try {
      const data = pyjson.loads(new TextDecoder('utf-8', { fatal: true }).decode(answer))
      if (!py.isDict(data) || !data.has('words')) return null
      const words = data.get('words')!
      if (!py.isList(words)) return null
      const found = words.map((word) => {
        if (!py.isDict(word) || !word.has('word') || !word.has('start') || !word.has('end')) throw new TypeError('not a word')
        return { word: py.strip(py.str(word.get('word'))), start: round(toFloat(word.get('start')!), 3), end: round(toFloat(word.get('end')!), 3) }
      })
      return found.length ? found : null
    } catch {
      return null
    }
  },
}

/** float(value), raising as Python does on a value that is not a number. */
function toFloat(value: py.Py): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint' || typeof value === 'boolean') return Number(value)
  if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value.trim()))) return Number(value.trim())
  throw new TypeError('not a number')
}

/** The key of a provider, null if its settings name no variable. Without its value `fail` says
 * so: a MediaGenError stops the Speech Provider, Unavailable skips the check. */
async function keyOf(provider: { name: string; endpoint: string }, settings: VoiceSettings, voice: Voice, kind: string, context: Context, fail: (message: string) => Error): Promise<string | null> {
  const variable = settings.key_env
  if (variable === null || variable === undefined) return null
  const found = await secret(variable, kind, voice.root, context.keys)
  if (found.key !== null) return found.key
  throw fail(`${where(provider)}: ${found.missing}`)
}

/** The answer of a provider to a request; Failed if it answers with an error, cannot be reached
 * or does not answer in `timeout` seconds. */
async function answer(request: HttpRequest, timeout: number, context: Context): Promise<Uint8Array> {
  try {
    return await send(request, timeout, context.fetch)
  } catch (error) {
    if (!(error instanceof HttpFailure)) throw error
    const failure = error.failure
    if (failure.kind === 'http') throw new Failed(`HTTP ${failure.status} ${decodeReplace(failure.body.slice(0, 600))}`, failure.status)
    if (failure.kind === 'timeout') throw new Failed(`no answer in ${timeout} s`)
    throw new Failed(`unreachable (${failure.reason})`)
  }
}

/** The MP3 of one block of the script, from the Speech Provider of the project. The tags go to
 * the model only if its Script Guide says it performs them. Rate limits and server errors are
 * retried. */
export async function speech(voice: Voice, text: string, seed: bigint | boolean, context: Context): Promise<Uint8Array> {
  if (!voice.guide.performed) text = spoken(text)
  const provider = voice.speech
  const key = await keyOf(provider, voice.speechSettings, voice, 'speech', context, (message) => new MediaGenError(message))
  const request = provider.request(voice.speechSettings, text, seed, voice.language, key)
  let problem = ''
  for (let attempt = 0; attempt < WAITS.length + 1; attempt++) {
    try {
      return await answer(request, context.timeouts.speech, context)
    } catch (error) {
      if (!(error instanceof Failed)) throw error
      problem = `${where(provider)}: ${error.message}`
      if (error.status !== null && !RETRY_STATUS.has(error.status)) throw new MediaGenError(problem)
    }
    if (attempt < WAITS.length) {
      context.print(`${problem}, retrying in ${WAITS[attempt]} s`)
      await context.sleep(WAITS[attempt]!)
    }
  }
  throw new MediaGenError(`${problem}, after ${WAITS.length + 1} attempts`)
}

function audioOf(path: string): Audio {
  return { filename: basename(path), data: readFileSync(path) }
}

/** What the Transcription Provider of the project hears in the audio, as plain text. */
export async function transcribe(voice: Voice, audio: string, context: Context, timeout: number = context.timeouts.transcription): Promise<string> {
  const provider = voice.check.transcription
  const settings = voice.check.settings
  if (!settings.url) throw new Unavailable(`${where(provider)}: no url in [check.${provider.name}] of ${voice.file}`)
  const key = await keyOf(provider, settings, voice, 'transcription', context, (message) => new Unavailable(message))
  const request = provider.request(settings, audioOf(audio), voice.language, key)
  let said: Uint8Array
  try {
    said = await answer(request, timeout, context)
  } catch (error) {
    if (error instanceof Failed) throw new Unavailable(`${where(provider)}: ${error.message}`)
    throw error
  }
  return provider.text(said)
}

/** The words of the whole voice with their start and end in seconds, as the Transcription
 * Provider times them; null if it cannot, does not answer, has no url or `words = false` in
 * [check] turns the call off. */
export async function timedWords(voice: Voice, audio: string, context: Context, timeout: number = context.timeouts.transcription): Promise<Array<{ word: string; start: number; end: number }> | null> {
  const provider = voice.check.transcription
  const settings = voice.check.settings
  if (!settings.url || !voice.check.words) return null
  try {
    const key = await keyOf(provider, settings, voice, 'transcription', context, (message) => new Unavailable(message))
    if (!provider.wordsRequest || !provider.words) return null
    const request = provider.wordsRequest(settings, audioOf(audio), voice.language, key)
    return provider.words(await answer(request, timeout, context))
  } catch (error) {
    if (error instanceof Unavailable || error instanceof Failed) return null
    throw error
  }
}

export const SPEECH_ADAPTERS: SpeechProvider[] = [elevenlabs, openaiCompatibleSpeech]
export const TRANSCRIPTION_ADAPTERS: TranscriptionProvider[] = [openaiCompatibleTranscription]
