// Port of ReelForge 0.16.0 tests/test_provider_registry.py: one registry per kind of Provider.
// The loading of reelforge.toml, `init` and `provider set` accept the names and require the
// settings through it: an adapter added to the registry is accepted by all three, and the names,
// the accepted values and the messages of before stay the same.
//
// The adapters themselves live outside this package (the Image, Speech and Transcription Providers
// in @social-forge/media-gen): here a new adapter is its name and its settings added with
// `register` (registry.ts), as ReelForge's tests add one to the adapters of its registry. Left out:
// the reelforge.toml of the ReelForge repo
// (test_the_project_of_the_repo_loads_with_its_providers_of_before).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConfigError, load, PROVIDERS, type Config } from '../../src/project/config.ts'
import { IMAGE_SETTINGS, names, register, schema, type Setting } from '../../src/project/registry.ts'
import { cleanScratch, cli, plain, readToml, scratch, type Done } from './helpers-a.ts'

const PROJECT = `[folders]
content = "c"
renders = "r"
examples = "e"
brand = "b"

[states]
drafts = "d"
approved = "a"
published = "p"

[page]
type = "educational"
language = "en"
formats = ["reel"]
`

/** The settings of the test Image Provider `studio`: one required, one optional. */
const STUDIO_SETTINGS: Setting[] = [
  { name: 'host', what: 'the host of the studio', required: true },
  { name: 'style', what: 'the house style', required: false },
]

/** A temporary project; reelforge.toml loading, init and provider set run in-process. */
function registryTest() {
  const test = {
    root: '',
    file: '',
    load(providers: string): Config {
      writeFileSync(test.file, PROJECT + providers)
      return load(test.root)
    },
    loadProblem(providers: string): string {
      try {
        test.load(providers)
      } catch (error) {
        if (error instanceof ConfigError) return error.message.replace(`${test.file}: `, '')
        throw error
      }
      throw new Error('load did not stop')
    },
    /** What `provider set <kind> <name>` prints, or the message it stops with. */
    async setProvider(kind: string, name: string, extra = ''): Promise<[string, string | number]> {
      writeFileSync(test.file, PROJECT + extra)
      return outcome(await cli(['provider', 'set', kind, name], test.root))
    },
    /** What `init` prints, or the message it stops with, in the empty project folder. */
    async init(answers: object, ...flags: string[]): Promise<[string, string | number]> {
      const file = join(scratch('project-answers-'), 'answers.json')
      writeFileSync(file, JSON.stringify({ language: 'en', name: 'X', ...answers }))
      return outcome(await cli(['init', '--answers', file, ...flags], test.root))
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    written: (): any => readToml(test.file),
  }
  beforeEach(() => {
    test.root = scratch('project-registry-')
    test.file = join(test.root, 'reelforge.toml')
  })
  afterEach(cleanScratch)
  return test
}

/** Like ReelForge's run_cli: stdout and 0, or stdout and the message of the stop. */
function outcome(done: Done): [string, string | number] {
  if (done.exit === 0) return [done.stdout, 0]
  expect(done.exit).toBe(1)
  return [done.stdout, done.stderr.replace(/\n$/, '')]
}

/** Registers the adapters of `kind` for the tests of the describe, and takes them out after
 * each, like mock.patch.dict of ReelForge's adapters: `settings` for images and renderer, the voice
 * file section for speech and transcription. */
function withAdapters(kind: string, adapters: Record<string, Setting[] | Record<string, string> | null>): void {
  const undo: Array<() => void> = []
  beforeEach(() => {
    for (const [name, value] of Object.entries(adapters)) {
      const voice = kind === 'speech' || kind === 'transcription'
      undo.push(register(kind, name, voice ? { section: (value ?? {}) as Record<string, string> } : { settings: value as Setting[] | null }))
    }
  })
  afterEach(() => {
    while (undo.length) undo.pop()!()
  })
}

describe('EveryNameHasAnAdapterTest', () => {
  const test = registryTest()

  it('test_the_names_the_config_accepts_are_the_names_of_the_adapters', () => {
    for (const kind of ['images', 'renderer']) expect(PROVIDERS[kind], kind).toEqual(names(kind))
  })

  it('test_the_names_and_their_order_are_those_of_before', () => {
    expect(PROVIDERS).toEqual({
      speech: ['elevenlabs', 'openai-compatible'],
      transcription: ['openai-compatible'],
      images: ['codex', 'openai-compatible', 'agy'],
      renderer: ['hyperframes'],
    })
  })

  it('test_the_settings_the_config_requires_are_those_the_adapter_declares', () => {
    expect(schema('images', 'openai-compatible')).toBe(IMAGE_SETTINGS)
    for (const name of ['codex', 'agy']) expect(schema('images', name)).toBeNull()
    expect(schema('renderer', 'hyperframes')).toBeNull()
    expect(test.loadProblem('[providers]\nimages = "openai-compatible"\n')).toBe(
      'images.openai-compatible is missing (the settings of the Image Provider chosen in ' + 'providers.images), a table with url, model and key_env',
    )
  })
})

describe('NewImageProviderTest', () => {
  // An Image Provider added to the registry: accepted everywhere, its settings required.
  const test = registryTest()
  withAdapters('images', { sketchpad: null, studio: STUDIO_SETTINGS })

  it('test_reelforge_toml_accepts_it_alone_and_in_a_list', () => {
    expect(test.load('[providers]\nimages = "sketchpad"\n').image_providers).toEqual(['sketchpad'])
    const project = test.load('[providers]\nimages = ["studio", "codex"]\n[images.studio]\nhost = "h"\n')
    expect(project.image_providers).toEqual(['studio', 'codex'])
    expect(Object.fromEntries(project.image_settings_of)).toEqual({ studio: { host: 'h', style: null } })
  })

  it('test_reelforge_toml_requires_its_declared_settings', () => {
    expect(test.loadProblem('[providers]\nimages = "studio"\n')).toBe(
      'images.studio is missing (the settings of the Image Provider chosen in providers.images), a table with host',
    )
    expect(test.loadProblem('[providers]\nimages = "studio"\n[images.studio]\nhost = ""\n')).toBe(
      'images.studio.host is missing (the host of the studio), a non-empty string',
    )
  })

  it('test_an_unknown_name_lists_it_among_the_known_ones', () => {
    expect(test.loadProblem('[providers]\nimages = "nope"\n')).toBe(
      'providers.images is «nope», but the engine knows only codex, openai-compatible, agy, sketchpad, studio',
    )
  })

  it('test_provider_set_accepts_it_and_asks_for_its_settings', async () => {
    expect(await test.setProvider('images', 'sketchpad')).toEqual([`${test.file}: providers.images is now «sketchpad»\n`, 0])
    expect(test.written().providers).toEqual({ images: 'sketchpad' })
    expect(await test.setProvider('images', 'studio')).toEqual([
      '',
      `${test.file}: providers.images «studio» needs its settings in [images.studio]: add the table with host (the host of the studio), then run again; nothing changed`,
    ])
  })

  it('test_init_accepts_it_and_writes_its_settings', async () => {
    const [printed, code] = await test.init({ providers: { images: 'studio' }, images_settings: { host: 'h' } })
    expect(code, printed).toBe(0)
    expect(test.written().images).toEqual({ studio: { host: 'h' } })
    expect(Object.fromEntries(load(test.root).image_settings_of)).toEqual({ studio: { host: 'h', style: null } })
  })

  it('test_init_requires_its_settings', async () => {
    expect(await test.init({ providers: { images: 'studio' } })).toEqual([
      '',
      'reelforge init: images is studio, whose settings (images_settings, or the --images-<setting> flags) lack host (the host of the studio)',
    ])
    expect(await test.init({ providers: { images: 'sketchpad' }, images_settings: { host: 'h' } })).toEqual([
      '',
      'reelforge init: images_settings are the settings of openai-compatible, studio, but images is sketchpad, which has none',
    ])
  })
})

describe('NewRendererTest', () => {
  // A Renderer added to the registry: accepted by the three, and the one the project gets.
  const test = registryTest()
  withAdapters('renderer', { plotter: null })

  it('test_reelforge_toml_accepts_it', () => {
    expect(test.load('[providers]\nrenderer = "plotter"\n').providers.get('renderer')).toBe('plotter')
  })

  it('test_provider_set_accepts_it', async () => {
    expect(await test.setProvider('renderer', 'plotter')).toEqual([`${test.file}: providers.renderer is now «plotter»\n`, 0])
  })

  it('test_init_accepts_it', async () => {
    const [printed, code] = await test.init({}, '--renderer', 'plotter')
    expect(code, printed).toBe(0)
    expect(test.written().providers.renderer).toBe('plotter')
  })
})

describe('NewVoiceProviderTest', () => {
  // A Speech or Transcription Provider added to the voice sections the Engine declares for the
  // adapters of the voice: accepted by reelforge.toml loading, init and provider set.
  const test = registryTest()
  withAdapters('speech', { piper: { model: 'the voice model' } })
  withAdapters('transcription', { whisper: {} })

  it('test_reelforge_toml_accepts_them', () => {
    const project = test.load('[providers]\nspeech = "piper"\ntranscription = "whisper"\n')
    expect([project.providers.get('speech'), project.providers.get('transcription')]).toEqual(['piper', 'whisper'])
    expect(test.loadProblem('[providers]\nspeech = "nope"\n')).toBe(
      'providers.speech is «nope», but the engine knows only elevenlabs, openai-compatible, piper',
    )
  })

  it('test_provider_set_accepts_them', async () => {
    expect(await test.setProvider('speech', 'piper')).toEqual([
      `${test.file}: providers.speech is now «piper»\nthe brand pack voice file, the speech_voice key of [knowledge] in brand.toml, needs the section [piper] with model (the voice model)\n`,
      0,
    ])
    expect(await test.setProvider('transcription', 'whisper')).toEqual([`${test.file}: providers.transcription is now «whisper»\n`, 0])
  })

  it('test_init_accepts_them', async () => {
    const [printed, code] = await test.init({}, '--speech', 'piper', '--transcription', 'whisper')
    expect(code, printed).toBe(0)
    const providers = test.written().providers
    expect([providers.speech, providers.transcription]).toEqual(['piper', 'whisper'])
  })
})

describe('SpeechAndTranscriptionOfBeforeTest', () => {
  const test = registryTest()

  it('test_reelforge_toml', () => {
    expect(test.load('[providers]\nspeech = "openai-compatible"\n').providers.get('speech')).toBe('openai-compatible')
    expect(test.load('[providers]\ntranscription = "openai-compatible"\n').providers.get('transcription')).toBe('openai-compatible')
    const cases: Record<string, string> = {
      '[providers]\ntranscription = "elevenlabs"\n': 'providers.transcription is ' + '«elevenlabs», but the engine knows only openai-compatible',
      '[providers]\nspeech = ["elevenlabs"]\n': "providers.speech is «['elevenlabs']», " + 'but the engine knows only elevenlabs, openai-compatible',
      '[providers]\nspeech = ""\n': 'providers.speech is «», but the engine knows only ' + 'elevenlabs, openai-compatible',
    }
    for (const [providers, problem] of Object.entries(cases)) expect(test.loadProblem(providers), providers).toBe(problem)
  })

  it('test_provider_set', async () => {
    expect(await test.setProvider('speech', 'openai-compatible')).toEqual([
      `${test.file}: providers.speech is now «openai-compatible»\n` +
        'the brand pack voice file, the speech_voice key of [knowledge] in brand.toml, ' +
        'needs the section [openai-compatible] with url (the address of the server, ' +
        'without /v1), voice (the name of the voice on the server) and model (the Speech ' +
        'Model of the server)\n',
      0,
    ])
    expect(await test.setProvider('transcription', 'openai-compatible')).toEqual([`${test.file}: providers.transcription is now «openai-compatible»\n`, 0])
    const cases: Array<[string, string, string]> = [
      ['speech', 'codex', 'providers.speech is «codex», but the engine knows only ' + 'elevenlabs, openai-compatible'],
      ['transcription', 'elevenlabs', 'providers.transcription is «elevenlabs», but the ' + 'engine knows only openai-compatible'],
    ]
    for (const [kind, name, problem] of cases) {
      expect(await test.setProvider(kind, name)).toEqual(['', `${test.file}: ${problem}`])
      expect(readFileSync(test.file, 'utf8')).toBe(PROJECT)
    }
  })

  it('test_init', async () => {
    const [printed, code] = await test.init({ providers: { speech: 'openai-compatible' } }, '--transcription', 'openai-compatible')
    expect(code, printed).toBe(0)
    expect(test.written().providers).toEqual({
      speech: 'openai-compatible',
      transcription: 'openai-compatible',
      images: 'codex',
      renderer: 'hyperframes',
    })
    const cases: Record<string, [[object, ...string[]], string]> = {
      'unknown speech provider': [[{}, '--speech', 'codex'], 'providers.speech is «codex», but the engine knows only elevenlabs, ' + 'openai-compatible'],
      'unknown transcription provider': [
        [{ providers: { transcription: 'elevenlabs' } }],
        'providers.transcription is «elevenlabs», but the engine knows only ' + 'openai-compatible',
      ],
    }
    for (const [name, [[answers, ...flags], problem]] of Object.entries(cases)) {
      rmSync(test.file, { force: true })
      expect(await test.init(answers, ...flags), name).toEqual(['', `reelforge init: ${problem}`])
      expect(existsSync(test.file)).toBe(false)
    }
  })
})

describe('MessagesOfBeforeTest', () => {
  const test = registryTest()

  it('test_reelforge_toml', () => {
    const cases: Record<string, string> = {
      '[providers]\nmusic = "x"\n': 'providers.music is not a kind of Provider: the kinds ' + 'are speech, transcription, images, renderer',
      '[providers]\nrenderer = "nope"\n': 'providers.renderer is «nope», but the engine ' + 'knows only hyperframes',
      '[providers]\nimages = "nope"\n': 'providers.images is «nope», but the engine knows ' + 'only codex, openai-compatible, agy',
      '[providers]\nspeech = "codex"\n': 'providers.speech is «codex», but the engine ' + 'knows only elevenlabs, openai-compatible',
      '[providers]\nimages = []\n':
        'providers.images is one name or a list of names ' + 'without repeats, in order of preference, among codex, openai-compatible, agy',
      '[providers]\nimages = ["codex", "codex"]\n':
        'providers.images is one name or a ' + 'list of names without repeats, in order of preference, among codex, ' + 'openai-compatible, agy',
      '[providers]\nrenderer = ["hyperframes"]\n': 'providers.renderer is ' + "«['hyperframes']», but the engine knows only hyperframes",
      '[providers]\nimages = "openai-compatible"\n[images.openai-compatible]\nurl = ""\n':
        'images.openai-compatible.url is missing (the address of the server, without ' + '/v1), a non-empty string',
      '[providers]\nimages = "openai-compatible"\n[images.openai-compatible]\nurl = "u"\nmodel = "m"\nkey_env = "k"\nsize = ""\n':
        'images.openai-compatible.size (the size ' + 'of the images, like 1024x1024), if present, is a non-empty string',
    }
    for (const [providers, problem] of Object.entries(cases)) expect(test.loadProblem(providers), providers).toBe(problem)
    writeFileSync(test.file, 'providers = 3\n' + PROJECT)
    expect(() => load(test.root)).toThrow(
      new ConfigError(`${test.file}: providers is a table of Providers by kind: the kinds are speech, ` + 'transcription, images, renderer'),
    )
  })

  it('test_provider_set', async () => {
    const cases: Array<[string, string, string]> = [
      ['music', 'x', 'providers.music is not a kind of Provider: the kinds are speech, ' + 'transcription, images, renderer'],
      ['renderer', 'nope', 'providers.renderer is «nope», but the engine knows only ' + 'hyperframes'],
      ['images', 'elevenlabs', 'providers.images is «elevenlabs», but the engine knows ' + 'only codex, openai-compatible, agy'],
      [
        'images',
        'openai-compatible',
        'providers.images «openai-compatible» needs its ' +
          'settings in [images.openai-compatible]: add the table with url (the address of the ' +
          'server, without /v1), model (the image model of the server) and key_env (the name ' +
          'of the variable with the key), then run again; nothing changed',
      ],
    ]
    for (const [kind, name, problem] of cases) {
      expect(await test.setProvider(kind, name), `${kind} ${name}`).toEqual(['', `${test.file}: ${problem}`])
      expect(readFileSync(test.file, 'utf8')).toBe(PROJECT)
    }
  })

  it('test_init', async () => {
    const cases: Record<string, [[object, ...string[]], string]> = {
      'unknown renderer': [[{}, '--renderer', 'nope'], 'providers.renderer is «nope», but the engine knows only hyperframes'],
      'unknown image provider': [[{ providers: { images: 'nope' } }], 'providers.images is «nope», but the engine knows only codex, ' + 'openai-compatible, agy'],
      'a list of image providers': [
        [{ providers: { images: ['codex', 'agy'] } }],
        'providers.images takes one Image Provider here: add the others later to ' + 'providers.images of reelforge.toml, in order of preference',
      ],
      'settings for a provider without': [
        [{}, '--images-url', 'u'],
        'images_settings are the settings of openai-compatible, but images is codex, ' + 'which has none',
      ],
      'settings missing': [
        [{}, '--images', 'openai-compatible'],
        'images is openai-compatible, whose settings (images_settings, or the ' +
          '--images-<setting> flags) lack url (the address of the server, without /v1), ' +
          'model (the image model of the server) and key_env (the name of the variable ' +
          'with the key)',
      ],
      'unknown setting': [
        [{ providers: { images: 'openai-compatible' }, images_settings: { x: 'u' } }],
        'images_settings is a table with url, model, key_env, size',
      ],
      'empty setting': [
        [{ providers: { images: 'openai-compatible' }, images_settings: { url: 'u', model: 'm', key_env: 'k', size: '' } }],
        'images_settings.size (the size of the images, like 1024x1024) is a non-empty ' + 'string',
      ],
    }
    for (const [name, [[answers, ...flags], problem]] of Object.entries(cases)) {
      expect(await test.init(answers, ...flags), name).toEqual(['', `reelforge init: ${problem}`])
      expect(existsSync(test.file)).toBe(false)
    }
  })
})
