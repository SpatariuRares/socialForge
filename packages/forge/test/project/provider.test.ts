// Port of ReelForge 0.16.0 tests/test_provider.py: `provider`, the Provider of each kind of work
// of a project, and `provider set <kind> <name>` to change it in reelforge.toml: only the line of
// that kind changes (or the table or the kind is added), the rest of the file stays
// byte-identical, and on any stop the file is unchanged.
//
// Left out: the voice skill's adapters (an import of ReelForge's skills/voice/scripts), and the
// texts of the usage and the README (forge-project's usage is its own).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { imageSettings, load, PROVIDERS } from '../../src/project/config.ts'
import { VOICE_SECTIONS, voiceFileSection } from '../../src/project/registry.ts'
import { cleanScratch, cli, scratch } from './helpers-a.ts'

// A project as a person writes it, with comments that must survive a change.
const PROJECT = `# My page: the configuration of the engine.
[folders]
content = "posts"      # the texts
renders = "built"
examples = "trials"
brand = "pack"

[states]
drafts = "to-review"
approved = "ready"
published = "out"

[page]
type = "educational"
language = "en"
formats = ["reel", "carousel"]
`
const TABLE = `
# Who does the work.
[providers]
speech = "elevenlabs"   # the presenter's voice
images = "codex"

# Kept for later.
[post_types.explainer]
model = "explainer"
`
const IMAGE_SECTION = `
[images.openai-compatible]
url = "http://localhost:8080"
model = "gpt-image-1"
key_env = "IMAGES_TEST_KEY"
`

/** Python's bytes.replace on the text of the file. */
const replaced = (text: Buffer, old: string, next: string): Buffer => Buffer.from(text.toString('utf8').replaceAll(old, next), 'utf8')

/** `provider` run from a subfolder of a temporary project. */
function providerTest() {
  const test = {
    root: '',
    file: '',
    inside: '',
    write(text: string): Buffer {
      writeFileSync(test.file, Buffer.from(text, 'utf8'))
      return readFileSync(test.file)
    },
    bytes: (): Buffer => readFileSync(test.file),
    /** What the command prints; a stop fails the test. */
    async provider(...argv: string[]): Promise<string> {
      const done = await cli(['provider', ...argv], test.inside)
      expect(done.exit, done.stderr).toBe(0)
      return done.stdout
    },
    /** The message the command stops with: one line on stderr, nothing on stdout. */
    async stopped(...argv: string[]): Promise<string> {
      const done = await cli(['provider', ...argv], test.inside)
      expect(done.exit).toBe(1)
      expect(done.stdout).toBe('')
      expect(done.stderr.endsWith('\n')).toBe(true)
      return done.stderr.slice(0, -1)
    },
  }
  beforeEach(() => {
    test.root = scratch('project-provider-')
    test.file = join(test.root, 'reelforge.toml')
    test.inside = join(test.root, 'a')
    mkdirSync(test.inside)
  })
  afterEach(cleanScratch)
  return test
}

describe('ListTest', () => {
  const test = providerTest()

  it('test_every_kind_with_its_current_provider_and_the_known_ones', async () => {
    test.write(PROJECT + '\n[providers]\nspeech = "openai-compatible"\n')
    expect(await test.provider()).toBe(
      'speech         openai-compatible  (known: elevenlabs, openai-compatible)\n' +
        'transcription  openai-compatible  (known: openai-compatible)\n' +
        'images         codex              (known: codex, openai-compatible, agy)\n' +
        'renderer       hyperframes        (known: hyperframes)\n',
    )
  })
})

describe('SetTest', () => {
  const test = providerTest()

  it('test_only_the_line_of_the_kind_changes', async () => {
    const before = test.write(PROJECT + TABLE)
    await test.provider('set', 'speech', 'openai-compatible')
    expect(test.bytes()).toEqual(replaced(before, 'speech = "elevenlabs"', 'speech = "openai-compatible"'))
    expect(load(test.inside).providers.get('speech')).toBe('openai-compatible')
  })

  it('test_a_file_with_windows_line_ends_keeps_them', async () => {
    for (const [project, added] of [
      [PROJECT + TABLE, ''],
      [PROJECT, '\r\n[providers]\r\nspeech = "openai-compatible"\r\n'],
    ] as const) {
      const before = test.write(project.replaceAll('\n', '\r\n'))
      await test.provider('set', 'speech', 'openai-compatible')
      expect(test.bytes()).toEqual(Buffer.concat([replaced(before, 'speech = "elevenlabs"', 'speech = "openai-compatible"'), Buffer.from(added)]))
    }
    // A table without the kind, its last line or its header the line before the new one.
    for (const table of ['[providers]\nimages = "codex"\n', '[providers]\n']) {
      const before = test.write((PROJECT + table).replaceAll('\n', '\r\n'))
      await test.provider('set', 'speech', 'openai-compatible')
      expect(test.bytes(), table).toEqual(Buffer.concat([before, Buffer.from('speech = "openai-compatible"\r\n')]))
    }
  })

  it('test_without_the_table_it_is_added_at_the_end', async () => {
    for (const project of [PROJECT, PROJECT.replace(/\n$/, '')]) {
      const before = test.write(project)
      await test.provider('set', 'speech', 'openai-compatible')
      expect(test.bytes()).toEqual(Buffer.from(PROJECT + '\n[providers]\nspeech = "openai-compatible"\n'))
      expect(test.bytes().subarray(0, before.length)).toEqual(before)
      expect(load(test.inside).providers.get('speech')).toBe('openai-compatible')
    }
  })

  it('test_without_the_kind_it_is_added_after_the_last_one_of_the_table', async () => {
    const before = test.write(PROJECT + TABLE.replace('speech = "elevenlabs"   # the presenter\'s voice\n', ''))
    await test.provider('set', 'speech', 'openai-compatible')
    expect(test.bytes()).toEqual(replaced(before, 'images = "codex"\n', 'images = "codex"\nspeech = "openai-compatible"\n'))
    expect(load(test.inside).providers.get('speech')).toBe('openai-compatible')
  })

  it('test_an_unknown_kind_or_name_stops_like_the_configuration_and_writes_nothing', async () => {
    const before = test.write(PROJECT + TABLE)
    expect(await test.stopped('set', 'video', 'hyperframes')).toBe(
      `${test.file}: providers.video is not a kind of Provider: the kinds are speech, ` + 'transcription, images, renderer',
    )
    expect(await test.stopped('set', 'speech', 'google')).toBe(
      `${test.file}: providers.speech is «google», but the engine knows only elevenlabs, ` + 'openai-compatible',
    )
    expect(test.bytes()).toEqual(before)
  })

  it('test_the_provider_a_kind_already_has_changes_nothing', async () => {
    const before = test.write(PROJECT + TABLE)
    expect(await test.provider('set', 'speech', 'elevenlabs')).toBe(`${test.file}: providers.speech is already «elevenlabs»: nothing changed\n`)
    expect(test.bytes()).toEqual(before)
  })

  it('test_a_missing_kind_set_to_its_default_is_added', async () => {
    // Absent from [providers] the kind takes its default; setting it writes the line.
    let before = test.write(PROJECT + TABLE)
    expect(await test.provider('set', 'renderer', 'hyperframes')).toBe(`${test.file}: providers.renderer is now «hyperframes»\n`)
    expect(test.bytes()).toEqual(replaced(before, 'images = "codex"\n', 'images = "codex"\nrenderer = "hyperframes"\n'))
    // Without the table, the table is added.
    before = test.write(PROJECT)
    await test.provider('set', 'speech', 'elevenlabs')
    expect(test.bytes()).toEqual(Buffer.concat([before, Buffer.from('\n[providers]\nspeech = "elevenlabs"\n')]))
  })

  it('test_providers_written_inline_or_as_dotted_keys_stop_and_write_nothing', async () => {
    for (const written of ['providers = { images = "codex" }\n', 'providers.images = "codex"\n']) {
      const before = test.write(written + PROJECT)
      expect(await test.stopped('set', 'speech', 'openai-compatible'), written).toBe(
        `${test.file}: providers is not written as a [providers] table: edit it by ` + 'hand, or write it as a [providers] table; nothing changed',
      )
      expect(test.bytes()).toEqual(before)
    }
  })

  it('test_a_change_the_engine_could_not_read_stops_and_writes_nothing', async () => {
    // The rest of the file is wrong: the new text would not load either.
    const before = test.write(PROJECT.replace('language = "en"', 'language = "xx"') + TABLE)
    const stop = await test.stopped('set', 'speech', 'openai-compatible')
    expect(stop.startsWith(`${test.file}: page.language is «xx»`), stop).toBe(true)
    expect(stop.endsWith(' (with providers.speech = «openai-compatible»; nothing changed)'), stop).toBe(true)
    expect(test.bytes()).toEqual(before)
  })
})

describe('ImageSettingsTest', () => {
  const test = providerTest()

  it('test_without_the_section_it_stops_with_the_table_and_its_keys', async () => {
    const before = test.write(PROJECT + TABLE)
    expect(await test.stopped('set', 'images', 'openai-compatible')).toBe(
      `${test.file}: providers.images «openai-compatible» needs its settings in ` +
        '[images.openai-compatible]: add the table with url (the address of the server, ' +
        'without /v1), model (the image model of the server) and key_env (the name of the ' +
        'variable with the key), then run again; nothing changed',
    )
    expect(test.bytes()).toEqual(before)
  })

  it('test_with_part_of_the_section_it_names_the_keys_to_add', async () => {
    const before = test.write(PROJECT + TABLE + '\n[images.openai-compatible]\nurl = "http://x"\n')
    expect(await test.stopped('set', 'images', 'openai-compatible')).toBe(
      `${test.file}: providers.images «openai-compatible» needs its settings in ` +
        '[images.openai-compatible]: add model (the image model of the server) and key_env ' +
        '(the name of the variable with the key), then run again; nothing changed',
    )
    expect(test.bytes()).toEqual(before)
  })

  it('test_with_the_section_it_succeeds', async () => {
    const before = test.write(PROJECT + TABLE + IMAGE_SECTION)
    expect(await test.provider('set', 'images', 'openai-compatible')).toBe(`${test.file}: providers.images is now «openai-compatible»\n`)
    expect(test.bytes()).toEqual(replaced(before, 'images = "codex"', 'images = "openai-compatible"'))
    const settings = imageSettings(load(test.inside))!
    expect([settings.url, settings.key_env]).toEqual(['http://localhost:8080', 'IMAGES_TEST_KEY'])
  })
})

describe('SpeechTest', () => {
  const test = providerTest()

  it('test_a_new_speech_provider_prints_the_section_of_the_voice_file', async () => {
    test.write(PROJECT + TABLE)
    expect(await test.provider('set', 'speech', 'openai-compatible')).toBe(
      `${test.file}: providers.speech is now «openai-compatible»\n` +
        'the brand pack voice file, the speech_voice key of [knowledge] in brand.toml, needs ' +
        'the section [openai-compatible] with url (the address of the server, without /v1), ' +
        'voice (the name of the voice on the server) and model (the Speech Model of the ' +
        'server)\n',
    )
    expect((await test.provider('set', 'speech', 'elevenlabs')).split('\n')[1]).toBe(
      'the brand pack voice file, the speech_voice key of [knowledge] in brand.toml, needs ' +
        'the section [elevenlabs] with voice_id (the id of the voice at ElevenLabs (My ' +
        'Voices, or the API))',
    )
  })

  it('test_every_speech_provider_has_a_voice_file_section', () => {
    expect(new Set(Object.keys(VOICE_SECTIONS))).toEqual(new Set(PROVIDERS.speech))
    for (const name of PROVIDERS.speech!) expect(voiceFileSection(name)).toContain(`[${name}]`)
  })
})

describe('ImageProvidersListTest', () => {
  const test = providerTest()
  const LIST = TABLE.replace('images = "codex"', 'images = ["agy", "codex"]  # by preference')

  it('test_the_overview_shows_the_whole_list', async () => {
    test.write(PROJECT + LIST)
    expect(await test.provider()).toContain('images         agy, codex         (known: codex, openai-compatible, agy)\n')
  })

  it('test_a_declared_provider_moves_first_and_nothing_is_appended', async () => {
    const before = test.write(PROJECT + LIST)
    expect(await test.provider('set', 'images', 'codex')).toBe(`${test.file}: providers.images is now «codex», then agy\n`)
    expect(test.bytes()).toEqual(replaced(before, 'images = ["agy", "codex"]', 'images = ["codex", "agy"]'))
    const project = load(test.inside)
    expect([project.providers.get('images'), project.image_providers]).toEqual(['codex', ['codex', 'agy']])
  })

  it('test_the_default_already_first_changes_nothing', async () => {
    const before = test.write(PROJECT + LIST)
    expect(await test.provider('set', 'images', 'agy')).toBe(`${test.file}: providers.images is already «agy», then codex: nothing changed\n`)
    expect(test.bytes()).toEqual(before)
  })

  it('test_an_undeclared_provider_is_added_first', async () => {
    const before = test.write(PROJECT + LIST + IMAGE_SECTION)
    await test.provider('set', 'images', 'openai-compatible')
    expect(test.bytes()).toEqual(replaced(before, 'images = ["agy", "codex"]', 'images = ["openai-compatible", "agy", "codex"]'))
  })

  it('test_a_list_on_several_lines_becomes_one_line', async () => {
    const before = test.write(PROJECT + LIST.replace('["agy", "codex"]', '[\n  "agy",\n  "codex",\n]'))
    await test.provider('set', 'images', 'codex')
    expect(test.bytes()).toEqual(replaced(before, '[\n  "agy",\n  "codex",\n]', '["codex", "agy"]'))
  })
})

describe('HelpTest', () => {
  const test = providerTest()

  it('test_help_prints_the_usage_and_exits_0', async () => {
    for (const flag of ['--help', '-h']) {
      const done = await cli(['provider', flag], test.inside)
      expect(done.exit, flag).toBe(0)
      // The usage of forge-project, not of reelforge.
      expect(done.stdout).toContain('usage: forge-project provider [set <kind> <name>]')
    }
  })
})
