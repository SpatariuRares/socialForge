// The voice commands (ReelForge's tests/test_skill_voice.py): the voice comes from the file of
// `[knowledge].speech_voice`, where `synthetic` and the AI line are optional; the Speech Provider
// is the project's, with its settings in the section of its name; each adapter builds its request;
// the Script Guide is the model's, the provider's default or the brand pack's, and its `tags` flag
// decides whether the tags reach the model; the Transcription Provider is the project's, with its
// settings in `[check.<provider>]`, optional, and its messages name it; the keys come from the
// environment or the project's .env files and are never printed; `lines` keeps the first seed the
// Transcription Provider recognises, keeps the paid audio when it does not answer, skips the
// blocks already made and writes the whole voice with the names of the settings.
//
// The providers are a fake fetch: no network, no credits, no keychain. The audio steps run the
// real ffmpeg.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { py, pyjson } from '../../src/project/index.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import '../../src/reel/adapters.ts'
import type { Context } from '../../src/images/context.ts'
import { secret } from '../../src/images/credentials.ts'
import { MediaGenError } from '../../src/images/errors.ts'
import type { Fetch } from '../../src/images/http.ts'
import { register, type TranscriptionProvider } from '../../src/images/registry.ts'
import { openaiCompatibleTranscription, speech, spoken, timedWords, transcribe, Unavailable } from '../../src/reel/voice/speech-providers.ts'
import { GUIDES, load, NAMES, TEMPLATE, type Voice } from '../../src/reel/voice/speech-settings.ts'
import * as voice from '../../src/reel/voice/voice.ts'
import { fakeContext } from '../images/helpers.ts'

const SETTINGS = `
name = "Test Voice"
synthetic = true
ai_disclosure = "The voice is AI-generated."
seeds = [1, 2, 3]

[elevenlabs]
voice_id = "abc123"

[openai-compatible]
url = "http://127.0.0.1:2/"
voice = "nova"
model = "tts-1"
key_env = "OPENAI_TEST_KEY"

[check.openai-compatible]
url = "http://127.0.0.1:1"

[check.same]
"start-up" = "startup"
`

let root = ''
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'skill-voice-')))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** `info --json` of a project with the voice settings `settings`, made by the Speech Provider
 * `speech`, as a parsed JSON object; `edit` changes it first. */
function project(settings: string | null = SETTINGS, speechProvider = 'elevenlabs', edit: (info: Record<string, unknown>) => void = () => {}): py.PyDict {
  const file = join(root, 'brand', 'knowledge', 'speech-voice.toml')
  if (settings !== null) {
    mkdirSync(join(root, 'brand', 'knowledge'), { recursive: true })
    writeFileSync(file, settings)
  }
  const info: Record<string, unknown> = {
    root,
    page: { language: 'en' },
    providers: { speech: speechProvider, transcription: 'openai-compatible' },
    brand: { file: join(root, 'brand', 'brand.toml') },
    knowledge: { speech_voice: { path: file, exists: existsSync(file) } },
  }
  edit(info)
  return pyjson.loads(JSON.stringify(info)) as py.PyDict
}

/** The one-line message of a stop. */
function stopped(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    if (error instanceof MediaGenError) return error.message
    throw error
  }
  throw new Error('it did not stop')
}

async function stoppedAsync(run: () => Promise<unknown>, kind: new (...args: never[]) => Error = MediaGenError): Promise<string> {
  try {
    await run()
  } catch (error) {
    if (error instanceof kind) return error.message
    throw error
  }
  throw new Error('it did not stop')
}

interface Sent {
  url: string
  method: string
  headers: Record<string, string>
  body: Buffer
}

type Answer = Uint8Array | string | { status: number; body: string } | Error

/** A fetch that answers `answer(request)` and keeps every request. */
function fetching(answer: (request: Sent) => Answer): { fetch: Fetch; sent: Sent[] } {
  const sent: Sent[] = []
  const fetch: Fetch = async (url, init) => {
    const request = { url, method: init.method, headers: { ...init.headers }, body: Buffer.from(init.body ?? new Uint8Array()) }
    sent.push(request)
    const found = answer(request)
    if (found instanceof Error) throw found
    if (typeof found === 'string' || found instanceof Uint8Array) return new Response(Buffer.from(found), { status: 200 })
    return new Response(found.body, { status: found.status })
  }
  return { fetch, sent }
}

function queued(answers: Answer[]): { fetch: Fetch; sent: Sent[] } {
  return fetching(() => answers.shift() ?? new Error('no answer scripted'))
}

function context(fetch: Fetch, env: Record<string, string> = {}, lines: string[] = []): Context {
  return fakeContext({ env, fetch, lines })
}

const run = (ctx: Context): voice.Run => ({ cwd: root, context: ctx })

/** The fields of a multipart request, by name, with the bytes of the take under `file`. */
function form(request: Sent): Record<string, string> {
  const boundary = /boundary=([0-9a-f]+)/.exec(request.headers['Content-Type'] ?? '')![1]!
  const fields: Record<string, string> = {}
  for (const part of request.body.toString('latin1').split(`--${boundary}`).slice(1, -1)) {
    const [head, ...rest] = part.slice(2).split('\r\n\r\n')
    const name = /name="([^"]*)"/.exec(head!)![1]!
    fields[name] = rest.join('\r\n\r\n').replace(/\r\n$/, '')
  }
  return fields
}

describe('SettingsTest', () => {
  it('test_the_voice_comes_from_the_knowledge_file_with_defaults', () => {
    const found = load(project())
    expect(found.name).toBe('Test Voice')
    expect(found.language).toBe('en')
    expect(found.speech.name).toBe('elevenlabs')
    expect(found.speechSettings).toEqual({ voice_id: 'abc123', model: 'eleven_v3', output_format: 'mp3_44100_128', key_env: 'ELEVENLABS_API_KEY' })
    expect(found.seeds).toEqual([1n, 2n, 3n])
    expect(found.check.same).toEqual(new Map([['start-up', 'startup']]))
    expect(found.names).toEqual(NAMES)
  })

  it('test_the_provider_is_the_one_of_the_project', () => {
    const found = load(project(SETTINGS, 'openai-compatible'))
    expect(found.speech.name).toBe('openai-compatible')
    expect(found.speechSettings).toEqual({ url: 'http://127.0.0.1:2/', voice: 'nova', model: 'tts-1', key_env: 'OPENAI_TEST_KEY' })
    expect(stopped(() => load(project(SETTINGS, 'other')))).toContain('elevenlabs, openai-compatible')
  })

  it('test_top_level_settings_say_where_they_go_for_the_project_s_provider', () => {
    const name = 'name = "Test Voice"\n'
    const old = SETTINGS.replace(name, name + 'voice_id = "abc123"\nmodel = "eleven_v3"\n')
    const said: Record<string, string> = { elevenlabs: 'move voice_id, model under [elevenlabs]', 'openai-compatible': 'move model under [openai-compatible]' }
    for (const [provider, move] of Object.entries(said)) {
      const message = stopped(() => load(project(old, provider)))
      expect(message.split('\n')).toHaveLength(1)
      expect(message).toContain('speech-voice.toml: voice_id, model at the top level')
      expect(message).toContain(move)
      if (provider === 'openai-compatible') {
        expect(message).not.toContain('[elevenlabs]')
        expect(message).toContain('voice_id is not a setting of openai-compatible')
      } else expect(message).not.toContain('not a setting')
    }
  })

  it('test_a_missing_section_or_setting_names_the_file_the_section_and_the_setting', () => {
    const eleven = '[elevenlabs]\nvoice_id = "abc123"\n'
    const cases: Array<[string, string, string]> = [
      ['elevenlabs', SETTINGS.replace(eleven, ''), '[elevenlabs] is missing'],
      ['elevenlabs', SETTINGS.replace(eleven, '[elevenlabs]\nmodel = "eleven_v3"\n'), '[elevenlabs] voice_id is missing'],
      ['openai-compatible', SETTINGS.replace('url = "http://127.0.0.1:2/"\n', ''), '[openai-compatible] url is missing'],
      ['openai-compatible', SETTINGS.replace('model = "tts-1"\n', ''), '[openai-compatible] model is missing'],
    ]
    for (const [provider, text, said] of cases) {
      const message = stopped(() => load(project(text, provider)))
      expect(message.split('\n')).toHaveLength(1)
      expect(message).toContain('speech-voice.toml: ' + said)
    }
  })

  it('test_only_the_section_of_the_provider_is_required', () => {
    const text = SETTINGS.split('[openai-compatible]')[0] + '[check]\n'
    expect(load(project(text)).speech.name).toBe('elevenlabs')
  })

  it('test_files_and_language_can_be_set', () => {
    const extra = '[files]\nvoice = "voce"\ntimings = "tempi.json"\n'
    const found = load(project('language = "it"\n' + SETTINGS + extra))
    expect(found.language).toBe('it')
    expect(found.names.voice).toBe('voce')
    expect(found.names.line).toBe('line')
  })

  it('test_without_the_key_it_says_what_to_declare', () => {
    const message = stopped(() => load(project(SETTINGS, 'elevenlabs', (info) => void (info.knowledge = {}))))
    expect(message).toContain('speech_voice = "<file>"')
    expect(message).toContain('speech-voice.toml')
  })

  it('test_a_missing_file_is_refused', () => {
    expect(stopped(() => load(project(null)))).toContain('does not exist')
  })

  it('test_a_voice_without_synthetic_or_not_synthetic_loads', () => {
    expect(load(project(SETTINGS.replace('synthetic = true', ''))).synthetic).toBeUndefined()
    expect(load(project(SETTINGS.replace('synthetic = true', 'synthetic = false'))).synthetic).toBe(false)
  })

  it('test_a_voice_without_ai_disclosure_loads', () => {
    expect(load(project(SETTINGS.replace('ai_disclosure = "The voice is AI-generated."', ''))).aiDisclosure).toBeNull()
  })

  it('test_unknown_file_names_are_refused', () => {
    expect(stopped(() => load(project(SETTINGS + '[files]\nwhatever = "x"\n')))).toContain('whatever')
  })

  it('test_the_template_is_valid_once_its_provider_section_is_filled_in', () => {
    const template = readFileSync(TEMPLATE, 'utf8')
    const cases: Record<string, [string, Record<string, string>]> = {
      elevenlabs: ['[elevenlabs] voice_id', { '<the voice id>': 'abc123' }],
      'openai-compatible': ['[openai-compatible] url', { '<the server address>': 'http://127.0.0.1:8880', '<the voice>': 'af_heart' }],
    }
    for (const [provider, [placeholder, values]] of Object.entries(cases)) {
      expect(stopped(() => load(project(template, provider)))).toContain(`${placeholder} is still the template's placeholder`)
      let filled = template
      for (const [old, value] of Object.entries(values)) filled = filled.replace(old, value)
      const found = load(project(filled, provider))
      expect(found.speech.name).toBe(provider)
      expect(found.check.settings.url).toBeNull()
    }
  })
})

describe('GuideTest', () => {
  it('test_the_model_s_own_guide_is_picked', () => {
    const found = load(project())
    expect(found.guide.path).toBe(join(GUIDES, 'elevenlabs', 'eleven_v3.md'))
    expect(found.guide.performed).toBe(true)
  })

  it('test_a_model_without_its_own_guide_falls_back_to_the_default', () => {
    const eleven = 'voice_id = "abc123"\n'
    const cases: Record<string, string> = { elevenlabs: SETTINGS.replace(eleven, eleven + 'model = "eleven_multilingual_v2"\n'), 'openai-compatible': SETTINGS }
    const performed: Record<string, boolean> = { elevenlabs: true, 'openai-compatible': false }
    for (const [provider, text] of Object.entries(cases)) {
      const found = load(project(text, provider))
      expect(found.guide.path).toBe(join(GUIDES, provider, 'default.md'))
      expect(found.guide.performed).toBe(performed[provider])
    }
  })

  it('test_the_brand_pack_s_guide_replaces_the_shipped_one', () => {
    const eleven = 'voice_id = "abc123"\n'
    const info = project(SETTINGS.replace(eleven, eleven + 'script_guide = "guides/ours.md"\n'))
    const ours = join(root, 'brand', 'knowledge', 'guides', 'ours.md')
    mkdirSync(join(root, 'brand', 'knowledge', 'guides'))
    writeFileSync(ours, '---\ntags: none\n---\n\nOur way of writing for eleven_v3.\n')
    const found = load(info)
    expect(found.guide.path).toBe(ours)
    expect(found.guide.performed).toBe(false)
  })

  it('test_a_missing_brand_pack_guide_stops_with_one_line', () => {
    const url = 'url = "http://127.0.0.1:2/"\n'
    const message = stopped(() => load(project(SETTINGS.replace(url, url + 'script_guide = "nowhere.md"\n'), 'openai-compatible')))
    expect(message.split('\n')).toHaveLength(1)
    expect(message).toContain('speech-voice.toml: [openai-compatible] script_guide')
    expect(message).toContain('nowhere.md does not exist')
  })

  it('test_a_guide_without_the_tags_flag_stops_with_one_line', () => {
    const eleven = 'voice_id = "abc123"\n'
    const info = project(SETTINGS.replace(eleven, eleven + 'script_guide = "ours.md"\n'))
    const ours = join(root, 'brand', 'knowledge', 'ours.md')
    for (const guide of ['Our way of writing.\n', '---\nmodel: eleven_v3\n---\n', '---\ntags: sometimes\n---\n']) {
      writeFileSync(ours, guide)
      const message = stopped(() => load(info))
      expect(message.split('\n')).toHaveLength(1)
      expect(message).toContain(`${ours}: the front matter needs`)
      expect(message).toContain('tags: performed')
      expect(message).toContain('tags: none')
    }
  })

  it('test_the_guide_command_prints_the_path_and_the_content_of_the_guide', () => {
    const guides: Record<string, string> = { elevenlabs: 'eleven_v3.md', 'openai-compatible': 'default.md' }
    for (const [provider, name] of Object.entries(guides)) {
      const lines: string[] = []
      const printed = voice.guide(load(project(SETTINGS, provider)), run(context(queued([]).fetch, {}, lines)))
      const path = join(GUIDES, provider, name)
      expect(lines).toEqual([`guide: ${path}`])
      expect(printed).toBe(readFileSync(path, 'utf8'))
    }
  })
})

describe('SecretTest', () => {
  it('test_the_environment_wins_then_the_env_files', async () => {
    writeFileSync(join(root, '.env'), "VOICE_TEST_KEY='from-file'\n")
    const keys = (env: Record<string, string>) => context(queued([]).fetch, env).keys
    expect(await secret('VOICE_TEST_KEY', 'speech', root, keys({ VOICE_TEST_KEY: 'from-env' }))).toEqual({ key: 'from-env' })
    expect(await secret('VOICE_TEST_KEY', 'speech', root, keys({}))).toEqual({ key: 'from-file' })
    expect((await secret('VOICE_NOT_THERE', 'speech', root, keys({}))).key).toBeNull()
  })

  it('test_a_missing_key_names_the_variable_only', async () => {
    const said: Record<string, string> = { elevenlabs: 'elevenlabs /v1/text-to-speech', 'openai-compatible': 'openai-compatible /v1/audio/speech' }
    for (const [provider, where] of Object.entries(said)) {
      const found = load(project(SETTINGS, provider))
      found.speechSettings = { ...found.speechSettings, key_env: 'VOICE_NONE' }
      expect(await stoppedAsync(() => speech(found, 'Hello', 1n, context(queued([]).fetch)))).toBe(
        `${where}: VOICE_NONE is missing from the environment and from the .env files of ${root}`,
      )
    }
  })

  it('test_show_prints_the_provider_and_its_settings_never_the_keys', () => {
    const shown: Record<string, string[]> = {
      elevenlabs: ['provider: elevenlabs', 'voice_id = abc123', 'model = eleven_v3', 'output_format = mp3_44100_128', 'key $ELEVENLABS_API_KEY'],
      'openai-compatible': ['provider: openai-compatible', 'url = http://127.0.0.1:2/', 'voice = nova', 'model = tts-1', 'key $OPENAI_TEST_KEY'],
    }
    const keys = { ELEVENLABS_API_KEY: 's3cr3t-eleven', OPENAI_TEST_KEY: 's3cr3t-openai' }
    for (const [provider, expected] of Object.entries(shown)) {
      const lines: string[] = []
      voice.show(load(project(SETTINGS, provider)), run(context(queued([]).fetch, keys, lines)))
      const out = lines.join('\n')
      for (const line of expected) expect(out).toContain(line)
      expect(out).not.toContain('s3cr3t')
    }
  })
})

describe('SpeechTest', () => {
  async function said(provider: string, answers: Answer[], settings = SETTINGS): Promise<[Uint8Array, Sent[], string[]]> {
    const { fetch, sent } = queued(answers)
    const lines: string[] = []
    const found = load(project(settings, provider))
    const audio = await speech(found, '[excited] Hello there.', 7n, context(fetch, { ELEVENLABS_API_KEY: 'eleven-key', OPENAI_TEST_KEY: 'openai-key' }, lines))
    return [audio, sent, lines]
  }

  it('test_elevenlabs_posts_the_text_to_the_voice_id', async () => {
    const [audio, sent] = await said('elevenlabs', ['mp3 audio'])
    expect(Buffer.from(audio).toString()).toBe('mp3 audio')
    const [request] = sent
    expect(sent).toHaveLength(1)
    expect(request!.method).toBe('POST')
    expect(request!.url).toBe('https://api.elevenlabs.io/v1/text-to-speech/abc123?output_format=mp3_44100_128')
    expect(request!.headers['xi-api-key']).toBe('eleven-key')
    expect(request!.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(request!.body.toString())).toEqual({ text: '[excited] Hello there.', model_id: 'eleven_v3', language_code: 'en', seed: 7 })
  })

  it('test_openai_compatible_posts_the_text_to_the_speech_api_without_a_seed', async () => {
    const [audio, sent] = await said('openai-compatible', ['mp3 audio'])
    expect(Buffer.from(audio).toString()).toBe('mp3 audio')
    expect(sent).toHaveLength(1)
    const [request] = sent
    expect(request!.method).toBe('POST')
    expect(request!.url).toBe('http://127.0.0.1:2/v1/audio/speech')
    expect(request!.headers.Authorization).toBe('Bearer openai-key')
    expect(request!.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(request!.body.toString())).toEqual({ model: 'tts-1', voice: 'nova', input: 'Hello there.', response_format: 'mp3' })
  })

  it('test_the_retries_and_the_errors_name_the_provider', async () => {
    const where: Record<string, string> = { elevenlabs: 'elevenlabs /v1/text-to-speech', 'openai-compatible': 'openai-compatible /v1/audio/speech' }
    for (const [provider, name] of Object.entries(where)) {
      const [audio, sent, printed] = await said(provider, [{ status: 503, body: 'busy' }, 'mp3 audio'])
      expect([Buffer.from(audio).toString(), sent.length]).toEqual(['mp3 audio', 2])
      expect(printed).toEqual([`${name}: HTTP 503 busy, retrying in 2 s`])
      expect(await stoppedAsync(() => said(provider, [{ status: 401, body: 'busy' }]))).toBe(`${name}: HTTP 401 busy`)
    }
  })

  it('test_the_tags_are_taken_out_when_the_guide_says_the_model_does_not_perform_them', async () => {
    const eleven = 'voice_id = "abc123"\n'
    const other = SETTINGS.replace(eleven, eleven + 'model = "eleven_multilingual_v2"\n')
    const ours = SETTINGS.replace(eleven, eleven + 'script_guide = "ours.md"\n')
    mkdirSync(join(root, 'brand', 'knowledge'), { recursive: true })
    writeFileSync(join(root, 'brand', 'knowledge', 'ours.md'), '---\ntags: none\n---\n')
    const cases: Record<string, [string, string, string]> = {
      'eleven_v3, tags: performed': ['elevenlabs', SETTINGS, 'text'],
      'another model, tags: performed': ['elevenlabs', other, 'text'],
      "the brand pack's guide, tags: none": ['elevenlabs', ours, 'text'],
      'openai-compatible, tags: none': ['openai-compatible', SETTINGS, 'input'],
    }
    const sent: Record<string, string> = {}
    for (const [name, [provider, settings, field]] of Object.entries(cases)) {
      const [, requests] = await said(provider, ['mp3 audio'], settings)
      sent[name] = JSON.parse(requests[0]!.body.toString())[field]
    }
    expect(sent).toEqual({
      'eleven_v3, tags: performed': '[excited] Hello there.',
      'another model, tags: performed': '[excited] Hello there.',
      "the brand pack's guide, tags: none": 'Hello there.',
      'openai-compatible, tags: none': 'Hello there.',
    })
  })

  it('test_openai_compatible_without_key_env_sends_no_key', async () => {
    const [, sent] = await said('openai-compatible', ['mp3 audio'], SETTINGS.replace('key_env = "OPENAI_TEST_KEY"\n', ''))
    expect(sent[0]!.headers.Authorization).toBeUndefined()
  })
})

describe('TranscriptionTest', () => {
  async function heard(settings = SETTINGS, answers: Answer[] = ['{"text": " Hello there. "}'], keys: Record<string, string> = {}): Promise<[string, Sent[]]> {
    const { fetch, sent } = queued(answers)
    const found = load(project(settings))
    const audio = join(root, 'take.wav')
    writeFileSync(audio, 'RIFF take')
    return [await transcribe(found, audio, context(fetch, keys)), sent]
  }

  it('test_the_transcription_provider_is_the_one_of_the_project', () => {
    const other: TranscriptionProvider = { ...openaiCompatibleTranscription, name: 'other' }
    const undo = register(other)
    try {
      const settings = SETTINGS + '[check.other]\nurl = "http://127.0.0.1:3"\nmodel = "tiny"\n'
      const check = load(project(settings, 'elevenlabs', (info) => void ((info.providers as Record<string, string>).transcription = 'other'))).check
      expect(check.transcription.name).toBe('other')
      expect(check.settings).toEqual({ url: 'http://127.0.0.1:3', key_env: null, model: 'tiny' })
      // A project without the [providers] table has the default.
      const fallback = load(project(settings, 'elevenlabs', (info) => void delete info.providers)).check
      expect(fallback.transcription.name).toBe('openai-compatible')
      expect(fallback.settings.url).toBe('http://127.0.0.1:1')
      expect(stopped(() => load(project(settings, 'elevenlabs', (info) => void (info.providers = { transcription: 'nobody' }))))).toBe(
        'providers.transcription is «nobody», but the voice skill knows only openai-compatible, other',
      )
    } finally {
      undo()
    }
    expect(stopped(() => load(project(SETTINGS, 'elevenlabs', (info) => void (info.providers = { transcription: 'nobody' }))))).toBe(
      'providers.transcription is «nobody», but the voice skill knows only openai-compatible',
    )
  })

  it('test_settings_directly_in_check_say_to_move_them_under_the_provider', () => {
    const old = SETTINGS.replace('[check.openai-compatible]\nurl = "http://127.0.0.1:1"\n', '[check]\nurl = "http://127.0.0.1:1"\nkey_env = "CHECK_TEST_KEY"\n')
    const message = stopped(() => load(project(old)))
    expect(message.split('\n')).toHaveLength(1)
    expect(message).toContain(
      'speech-voice.toml: url, key_env directly in [check]: move them under [check.openai-compatible], the section of the Transcription Provider of the project',
    )
  })

  it('test_without_the_section_or_its_url_the_check_is_skipped', async () => {
    for (const settings of [
      SETTINGS.replace('[check.openai-compatible]\nurl = "http://127.0.0.1:1"\n', ''),
      SETTINGS.replace('url = "http://127.0.0.1:1"\n', 'model = "small"\n'),
      SETTINGS.replace('url = "http://127.0.0.1:1"\n', 'url = ""\n'),
    ]) {
      const message = await stoppedAsync(() => heard(settings, []), Unavailable)
      expect(message.startsWith('openai-compatible /v1/audio/transcriptions: no url in [check.openai-compatible] of ')).toBe(true)
      expect(message).toContain('speech-voice.toml')
    }
  })

  it('test_the_template_s_placeholder_url_stops', () => {
    const settings = SETTINGS.replace('url = "http://127.0.0.1:1"\n', 'url = "<the server>"\n')
    expect(stopped(() => load(project(settings)))).toContain("[check.openai-compatible] url is still the template's placeholder")
  })

  it('test_a_provider_section_that_is_not_a_table_stops', () => {
    const settings = SETTINGS.replace(
      '[check.openai-compatible]\nurl = "http://127.0.0.1:1"\n\n[check.same]\n',
      '[check]\nopenai-compatible = "http://127.0.0.1:1"\n\n[check.same]\n',
    )
    const message = stopped(() => load(project(settings)))
    expect(message.split('\n')).toHaveLength(1)
    expect(message).toContain('speech-voice.toml: [check.openai-compatible] is not a table')
  })

  it('test_the_messages_name_the_provider', async () => {
    const where = 'openai-compatible /v1/audio/transcriptions'
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' })
    const cases: Array<[Answer, string]> = [
      [{ status: 503, body: 'busy' }, `${where}: HTTP 503 busy`],
      [new TypeError('refused'), `${where}: unreachable (refused)`],
      [timeout, `${where}: no answer in 900 s`],
    ]
    for (const [answer, said] of cases) expect(await stoppedAsync(() => heard(SETTINGS, [answer]), Unavailable)).toBe(said)
    const settings = SETTINGS.replace('url = "http://127.0.0.1:1"\n', 'url = "http://127.0.0.1:1"\nkey_env = "CHECK_NONE"\n')
    expect(await stoppedAsync(() => heard(settings, []), Unavailable)).toBe(`${where}: CHECK_NONE is missing from the environment and from the .env files of ${root}`)
  })

  it('test_openai_compatible_posts_the_take_to_the_transcription_api', async () => {
    const [text, sent] = await heard()
    expect(text).toBe('Hello there.')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.method).toBe('POST')
    expect(sent[0]!.url).toBe('http://127.0.0.1:1/v1/audio/transcriptions')
    expect(sent[0]!.headers.Authorization).toBeUndefined()
    expect(form(sent[0]!)).toEqual({ model: 'small', language: 'en', response_format: 'json', file: 'RIFF take' })
  })

  it('test_openai_compatible_sends_the_bearer_key_of_key_env', async () => {
    const settings = SETTINGS.replace('url = "http://127.0.0.1:1"\n', 'url = "http://127.0.0.1:1/"\nmodel = "large-v3"\nkey_env = "CHECK_TEST_KEY"\n')
    const [, sent] = await heard(settings, undefined, { CHECK_TEST_KEY: 'check-key' })
    expect(sent[0]!.url).toBe('http://127.0.0.1:1/v1/audio/transcriptions')
    expect(sent[0]!.headers.Authorization).toBe('Bearer check-key')
    expect(form(sent[0]!).model).toBe('large-v3')
  })

  async function timed(answers: Answer[], settings = SETTINGS): Promise<[Array<{ word: string; start: number; end: number }> | null, Sent[]]> {
    const { fetch, sent } = queued(answers)
    const audio = join(root, 'voice.wav')
    writeFileSync(audio, 'RIFF voice')
    return [await timedWords(load(project(settings)), audio, context(fetch)), sent]
  }

  it('test_openai_compatible_times_the_words_of_the_whole_voice', async () => {
    const answer = { text: 'Hello there.', words: [{ word: 'Hello', start: 0.12, end: 0.5 }, { word: 'there.', start: 0.61, end: 1.0049 }] }
    const [words, sent] = await timed([JSON.stringify(answer)])
    expect(words).toEqual([{ word: 'Hello', start: 0.12, end: 0.5 }, { word: 'there.', start: 0.61, end: 1.005 }])
    expect(sent).toHaveLength(1)
    expect(sent[0]!.url).toBe('http://127.0.0.1:1/v1/audio/transcriptions')
    expect(form(sent[0]!)).toEqual({ model: 'small', language: 'en', response_format: 'verbose_json', 'timestamp_granularities[]': 'word', file: 'RIFF voice' })
  })

  it('test_the_word_timings_can_be_turned_off_in_the_voice_file', async () => {
    expect(load(project()).check.words).toBe(true)
    const off = SETTINGS.replace('[check.openai-compatible]\n', '[check]\nwords = false\n\n[check.openai-compatible]\n')
    const [words, sent] = await timed(['{"words": []}'], off)
    expect(words).toBeNull()
    expect(sent).toEqual([])
    const message = stopped(() => load(project(off.replace('words = false', 'words = "no"'))))
    expect(message).toContain('speech-voice.toml: [check] words is true or false')
    expect(message.split('\n')).toHaveLength(1)
  })

  it('test_a_provider_that_cannot_time_words_gives_none', async () => {
    for (const answer of ['{"text": "Hello there."}', { status: 400, body: 'no verbose_json' }, 'not json'] as Answer[]) {
      expect((await timed([answer]))[0]).toBeNull()
    }
  })
})

describe('ShowTest', () => {
  function shown(settings: string, env: Record<string, string> = {}): string {
    const lines: string[] = []
    voice.show(load(project(settings)), run(context(queued([]).fetch, env, lines)))
    return lines.map((line) => line + '\n').join('')
  }

  it('test_show_prints_synthetic_when_it_is_set', () => {
    expect(shown(SETTINGS)).toContain('synthetic: true')
    expect(shown(SETTINGS.replace('= true', '= false'))).toContain('synthetic: false')
    const printed = shown(SETTINGS.replace('synthetic = true', '').replace('ai_disclosure = "The voice is AI-generated."', ''))
    expect(printed).not.toContain('synthetic')
    expect(printed).not.toContain('None')
  })

  it('test_show_prints_the_transcription_provider_and_its_settings_never_the_keys', () => {
    const settings = SETTINGS.replace('url = "http://127.0.0.1:1"\n', 'url = "http://127.0.0.1:1"\nkey_env = "CHECK_TEST_KEY"\n')
    const printed = shown(settings, { CHECK_TEST_KEY: 's3cr3t-check' })
    expect(printed).toContain('transcription: openai-compatible, url = http://127.0.0.1:1, model = small, key $CHECK_TEST_KEY\n')
    expect(printed).not.toContain('s3cr3t')
    expect(shown(SETTINGS)).toContain('transcription: openai-compatible, url = http://127.0.0.1:1, model = small, no key\n')
    expect(shown(SETTINGS.replace('url = "http://127.0.0.1:1"\n', ''))).toContain(
      'transcription: openai-compatible, no url in [check.openai-compatible]: the check is skipped\n',
    )
  })
})

describe('WordsTest', () => {
  it('test_tags_are_not_said', () => {
    expect(spoken('[excited] Hello! [short pause] Bye.')).toBe('Hello! Bye.')
  })

  it('test_accents_case_and_same_spellings_do_not_count', () => {
    expect(voice.words('Una Start-up è qui', new Map([['start-up', 'startup']]))).toEqual(['una', 'startup', 'e', 'qui'])
  })
})

describe('DisclosureTest', () => {
  it('test_the_caption_must_carry_the_ai_line', () => {
    const found = load(project())
    const caption = join(root, 'caption.txt')
    writeFileSync(caption, 'A post.\nThe voice is AI-generated.\n#tag')
    voice.disclosure(found, caption, run(context(queued([]).fetch)))
    writeFileSync(caption, 'A post.\n#tag')
    expect(stopped(() => voice.disclosure(found, caption, run(context(queued([]).fetch))))).toContain('The voice is AI-generated.')
  })

  it('test_without_an_ai_line_there_is_no_disclosure_to_check', () => {
    const found = load(project(SETTINGS.replace('ai_disclosure = "The voice is AI-generated."', '')))
    const caption = join(root, 'caption.txt')
    writeFileSync(caption, 'A post.\n#tag')
    const lines: string[] = []
    voice.disclosure(found, caption, run(context(queued([]).fetch, {}, lines)))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('no disclosure to check')
  })
})

describe('LinesTest', () => {
  const SCRIPT = { tags: ['[excited] Hello there.', '[warm] Goodbye.'], pauses: [0.3, 0.0] }
  let tone: Buffer
  let folder: string
  let calls: Array<[string, unknown]>

  beforeEach(() => {
    const file = join(root, 'tone.mp3')
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=0.6', '-c:a', 'libmp3lame', file])
    tone = readFileSync(file)
    calls = []
    folder = join(root, 'voices')
    mkdirSync(folder)
    writeFileSync(join(folder, 'script.json'), JSON.stringify(SCRIPT).replace('"pauses":[0.3,0]', '"pauses":[0.3,0.0]'))
  })

  /** The lines of the script, the Speech Provider answering the tone, the Transcription Provider
   * hearing `hears()` (an Error: it does not answer), timing `words` or none. */
  async function runLines(found: Voice, hears: () => string | Error, words: unknown = null, env: Record<string, string> = { ELEVENLABS_API_KEY: 'eleven-key' }): Promise<string[]> {
    const { fetch } = fetching((request) => {
      if (request.url.includes('/v1/text-to-speech/') || request.url.endsWith('/v1/audio/speech')) {
        const body = JSON.parse(request.body.toString())
        calls.push([body.text ?? body.input, body.seed])
        return tone
      }
      if (request.body.includes('verbose_json')) return JSON.stringify(words === null ? { text: '' } : { words })
      const said = hears()
      return said instanceof Error ? said : JSON.stringify({ text: said })
    })
    const lines: string[] = []
    await voice.lines(found, join(folder, 'script.json'), folder, run(context(fetch, env, lines)))
    return lines
  }

  it('test_the_first_recognised_seed_is_kept', async () => {
    const found = load(project())
    const heard = ['Hello hair.', 'Hello there.', 'Goodbye.']
    await runLines(found, () => heard.shift()!)
    expect(calls.map(([, seed]) => seed)).toEqual([1, 2, 1])
    expect(calls[0]![0]).toBe('[excited] Hello there.')
    for (const name of ['line-1.wav', 'line-2.wav', 'voice.wav', 'voice.mp3', 'timings.json']) expect(existsSync(join(folder, name)), name).toBe(true)
    const timings = JSON.parse(readFileSync(join(folder, 'timings.json'), 'utf8')) as Array<Record<string, unknown>>
    expect(timings.map((t) => t.text)).toEqual(['Hello there.', 'Goodbye.'])
    expect(timings[0]!.end as number).toBeLessThan(timings[1]!.start as number)
    expect(timings.map((t) => Object.keys(t).sort())).toEqual([['end', 'n', 'start', 'text'], ['end', 'n', 'start', 'text']])
  })

  it('test_the_words_the_provider_times_go_to_their_block', async () => {
    const found = load(project())
    const timed = [
      { word: 'Hello', start: 0.05, end: 0.3 },
      { word: 'there.', start: 0.32, end: 0.55 },
      { word: 'Goodbye.', start: 1.0, end: 1.4 },
    ]
    await runLines(found, () => 'Hello there. Goodbye.', timed)
    const timings = JSON.parse(readFileSync(join(folder, 'timings.json'), 'utf8')) as Array<Record<string, unknown>>
    expect(timings.map((t) => t.words)).toEqual([timed.slice(0, 2), timed.slice(2)])
  })

  it('test_without_the_transcription_provider_the_first_take_is_kept_and_said', async () => {
    const found = load(project())
    const printed = await runLines(found, () => new TypeError('server off'))
    expect(calls.map(([, seed]) => seed)).toEqual([1, 1])
    expect(printed).toContain('Transcription Provider unavailable (openai-compatible /v1/audio/transcriptions: unreachable (server off)): no check')
    expect(existsSync(join(folder, 'voice.wav'))).toBe(true)
  })

  it('test_a_second_run_skips_the_blocks_already_made', async () => {
    const found = load(project())
    await runLines(found, () => 'Hello there. Goodbye.')
    calls = []
    const printed = await runLines(found, () => '')
    expect(calls).toEqual([])
    expect(printed.some((line) => line.includes('1 already done: line-1.wav'))).toBe(true)
  })

  it('test_the_names_of_the_settings_are_used', async () => {
    const names = '[files]\nvoice = "voce"\ntimings = "tempi.json"\nline = "riga"\ntakes = "prove"\n'
    const found = load(project(SETTINGS + names))
    await runLines(found, () => 'Hello there. Goodbye.')
    for (const name of ['riga-1.wav', 'voce.wav', 'voce.mp3', 'tempi.json', 'prove/riga-1-1.mp3']) expect(existsSync(join(folder, name)), name).toBe(true)
    expect(existsSync(join(folder, 'voice.wav'))).toBe(false)
  })

  it('test_a_provider_without_seeds_makes_one_take_per_seed', async () => {
    const found = load(project(SETTINGS, 'openai-compatible'))
    await runLines(found, () => 'Something else.', null, { OPENAI_TEST_KEY: 'openai-key' })
    expect(calls).toHaveLength(6)
    expect(calls.every(([, seed]) => seed === undefined)).toBe(true)
    for (const n of [1, 2]) for (const seed of [1, 2, 3]) expect(existsSync(join(folder, 'takes', `line-${n}-${seed}.mp3`))).toBe(true)
  })
})
