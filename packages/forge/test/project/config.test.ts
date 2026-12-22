// Port of ReelForge 0.16.0 tests/test_config.py: the project configuration (reelforge.toml) is
// found by walking up from the current folder, and a missing or wrong field stops with a clear
// error, without guessing values and without writing anything.
//
// Left out: python_path on sys.path (add_python_path; nothing is imported here), the brand pack
// modules (BrandPackModulesTest), the reelforge.toml of the ReelForge repo (ProjectConfigTest and
// test_the_test_project_declares_the_explainer_without_source), and the check and fill of a post
// (other ReelForge commands). The test brand pack of the repo (tests/fixture/brand) is the
// example brand pack here.
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ConfigError, imageSettings, load, states } from '../../src/project/config.ts'
import { joined } from '../../src/project/registry.ts'
import { cleanScratch, cli, files, plain, scratch, writeExampleBrand } from './helpers-a.ts'

// The brand pack of the readers' tests, outside every project, with absolute paths.
const shared = realpathSync(mkdtempSync(join(tmpdir(), 'project-config-brand-')))
const BRAND = join(shared, 'brand')
beforeAll(() => {
  mkdirSync(BRAND)
  writeExampleBrand(BRAND, BRAND)
})
afterAll(() => rmSync(shared, { recursive: true, force: true }))

const VALID = `[folders]
content = "posts"
renders = "built"
examples = "trials"
brand = "{brand}"

[states]
drafts = "to-review"
approved = "ready"
published = "out"

[page]
type = "educational"
language = "en"
formats = ["reel", "carousel", "image"]
`
const format = (text: string, brand = BRAND): string => text.replaceAll('{brand}', brand)

/** A temporary project with its configuration and a subfolder to start from. */
function projectTest(): { root: string; inside: string; writeConfig: (text?: string) => void } {
  const project = {
    root: '',
    inside: '',
    writeConfig(text = VALID): void {
      writeFileSync(join(project.root, 'reelforge.toml'), format(text))
    },
  }
  beforeEach(() => {
    project.root = scratch('project-config-')
    project.inside = join(project.root, 'a', 'b')
    mkdirSync(project.inside, { recursive: true })
  })
  afterEach(cleanScratch)
  return project
}

/** The ConfigError `load(start)` stops with. */
function loadError(start: string): ConfigError {
  try {
    load(start)
  } catch (error) {
    if (error instanceof ConfigError) return error
    throw error
  }
  throw new Error('load did not stop')
}

describe('LoadTest', () => {
  const project = projectTest()

  it('test_the_config_is_found_from_a_subfolder_and_its_folders_are_relative_to_it', () => {
    project.writeConfig()
    const config = load(project.inside)
    expect(config.root).toBe(project.root)
    expect([config.content, config.renders, config.examples, config.brand]).toEqual([
      join(project.root, 'posts'),
      join(project.root, 'built'),
      join(project.root, 'trials'),
      BRAND,
    ])
    expect(states(config)).toEqual(['to-review', 'ready', 'out'])
    expect(config.page_type).toBe('educational')
    expect(config.language).toBe('en')
    expect(config.formats).toEqual(['reel', 'carousel', 'image'])
  })

  it('test_a_missing_config_says_which_file_and_from_where', () => {
    const error = loadError(project.inside)
    expect(error.message).toContain('reelforge.toml')
    expect(error.message).toContain(project.inside)
  })

  it('test_every_required_field_missing_is_named', () => {
    const fields: Record<string, string> = {
      'folders.content': 'content = "posts"\n',
      'folders.renders': 'renders = "built"\n',
      'folders.examples': 'examples = "trials"\n',
      'folders.brand': `brand = "${BRAND}"\n`,
      'states.drafts': 'drafts = "to-review"\n',
      'states.approved': 'approved = "ready"\n',
      'states.published': 'published = "out"\n',
      'page.type': 'type = "educational"\n',
      'page.language': 'language = "en"\n',
    }
    for (const [field, line] of Object.entries(fields)) {
      project.writeConfig(format(VALID).replace(line, ''))
      expect(loadError(project.inside).message).toContain(field)
    }
  })

  it('test_without_a_language_the_config_says_it_is_required', () => {
    project.writeConfig(VALID.replace('language = "en"\n', ''))
    expect(loadError(project.inside).message).toBe(
      `${join(project.root, 'reelforge.toml')}: page.language is missing (the language of the ` + 'posts), a non-empty string',
    )
  })

  it('test_wrong_values_are_refused_with_the_field_and_the_allowed_ones', () => {
    const wrong: Record<string, [string, string]> = {
      'page.type': ['type = "educational"', 'type = "news"'],
      'page.language': ['language = "en"', 'language = "xx"'],
      'page.formats': ['formats = ["reel", "carousel", "image"]', 'formats = ["story"]'],
      'states.approved': ['approved = "ready"', 'approved = "to-review"'],
      'folders.renders': ['renders = "built"', 'renders = 3'],
    }
    for (const [field, [line, replacement]] of Object.entries(wrong)) {
      project.writeConfig(format(VALID).replace(line, replacement))
      expect(loadError(project.inside).message).toContain(field)
    }
  })

  it('test_an_unknown_language_names_the_known_ones', () => {
    project.writeConfig(VALID.replace('language = "en"', 'language = "xx"'))
    expect(loadError(project.inside).message).toContain('page.language is «xx», but the engine knows only it, en')
  })

  // Windows has no read permission bit that chmod can take away: skipped there.
  it.skipIf(process.platform === 'win32')('test_a_file_that_cannot_be_read_is_an_error_not_a_traceback', () => {
    project.writeConfig()
    const file = join(project.root, 'reelforge.toml')
    // A file without the read permission, in place of ReelForge's mock of Path.read_text: the
    // error of a real read names the file, as Python's PermissionError does.
    chmodSync(file, 0o000)
    try {
      expect(loadError(project.inside).message).toBe(`${file}: cannot be read ([Errno 13] Permission denied: '${file}')`)
    } finally {
      chmodSync(file, 0o644)
    }
  })

  it('test_the_reference_folder_is_optional_and_relative_to_the_config', () => {
    project.writeConfig()
    expect(load(project.inside).reference).toBeNull()
    project.writeConfig(VALID.replace('[states]', 'reference = "copy"\n\n[states]'))
    expect(load(project.inside).reference).toBe(join(project.root, 'copy'))
    project.writeConfig(VALID.replace('[states]', 'reference = 3\n\n[states]'))
    expect(loadError(project.inside).message).toContain('folders.reference')
  })

  it('test_a_file_that_is_not_toml_is_an_error_not_a_traceback', () => {
    project.writeConfig('[folders\n')
    expect(loadError(project.inside).message).toContain('reelforge.toml')
  })
})

describe('PythonPathTest', () => {
  const project = projectTest()
  const writeConfig = (text = VALID, pythonPath: string | null = null): void =>
    project.writeConfig((pythonPath !== null ? `python_path = ${pythonPath}\n\n` : '') + text)

  it('test_without_python_path_no_folder_is_added', () => {
    writeConfig()
    expect(load(project.inside).python_path).toEqual([])
  })

  it('test_the_folders_are_relative_to_the_config_in_the_order_given', () => {
    for (const name of ['social', 'lib']) mkdirSync(join(project.root, name))
    writeConfig(VALID, '["social", "lib"]')
    expect(load(project.inside).python_path).toEqual([join(project.root, 'social'), join(project.root, 'lib')])
  })

  it('test_a_malformed_python_path_is_refused_with_its_name', () => {
    for (const value of ['"social"', '[""]', '[3]', '["social", " "]']) {
      mkdirSync(join(project.root, 'social'), { recursive: true })
      writeConfig(VALID, value)
      expect(loadError(project.inside).message, value).toContain('python_path')
    }
  })

  it('test_a_missing_folder_is_refused_with_the_key_and_the_folder', () => {
    mkdirSync(join(project.root, 'social'))
    writeConfig(VALID, '["social", "nowhere"]')
    const message = loadError(project.inside).message
    expect(message).toContain('python_path')
    expect(message).toContain('nowhere')
    expect(message).toContain(join(project.root, 'nowhere'))
  })
})

/** `forge-project` run from a subfolder of a temporary project, its brand pack in pack/. */
function commandProject(): ReturnType<typeof projectTest> {
  const project = projectTest()
  project.writeConfig = (text = VALID): void => {
    const pack = join(project.root, 'pack')
    mkdirSync(pack, { recursive: true })
    writeExampleBrand(pack, BRAND)
    writeFileSync(join(project.root, 'reelforge.toml'), format(text, 'pack'))
  }
  return project
}

describe('CommandTest', () => {
  const project = commandProject()

  it('test_without_a_config_the_command_stops_with_a_clear_error_and_writes_nothing', async () => {
    mkdirSync(join(project.root, 'posts', 'to-review', 'trial'), { recursive: true })
    writeFileSync(join(project.root, 'posts', 'to-review', 'trial', 'copy.json'), '{}')
    const before = files(project.root)
    // The configuration is read before any command: fill itself is ReelForge's.
    const done = await cli(['fill', 'trial'], project.inside)
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toContain('reelforge.toml')
    expect(done.stderr).not.toContain('Traceback')
    expect(files(project.root)).toEqual(before)
  })

  it('test_with_an_incomplete_config_the_command_stops_with_a_clear_error_and_writes_nothing', async () => {
    project.writeConfig(VALID.replace('renders = "built"\n', ''))
    mkdirSync(join(project.root, 'posts', 'to-review', 'trial'), { recursive: true })
    writeFileSync(join(project.root, 'posts', 'to-review', 'trial', 'copy.json'), '{}')
    const before = files(project.root)
    const done = await cli(['fill', 'trial'], project.inside)
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toContain('folders.renders')
    expect(done.stderr).not.toContain('Traceback')
    expect(files(project.root)).toEqual(before)
  })
})

const POST_TYPES = `
[post_types.story]
model = "startup"
facts_command = ["python3", "source.py", "--json"]

[post_types.topic]
model = "explainer"
facts_command = "python3 other.py"

[post_types.free]
model = "explainer"
`

describe('PostTypesTest', () => {
  const project = projectTest()

  it('test_each_post_type_has_its_model_and_its_facts_command', () => {
    project.writeConfig(VALID + POST_TYPES)
    const types = load(project.inside).post_types
    expect([...types.keys()]).toEqual(['story', 'topic', 'free'])
    expect(types.get('story')!.model).toBe('startup')
    expect(types.get('story')!.facts_command).toEqual(['python3', 'source.py', '--json'])
    // A string is split like the shell does, without going through the shell.
    expect(types.get('topic')!.facts_command).toEqual(['python3', 'other.py'])
    // Without a command the post starts with empty facts.
    expect(types.get('free')!.facts_command).toBeNull()
  })

  it('test_without_post_types_none_is_declared', () => {
    project.writeConfig()
    expect(load(project.inside).post_types.size).toBe(0)
  })

  it('test_a_post_type_without_model_or_with_a_wrong_command_is_refused', () => {
    const command = 'facts_command = ["python3", "source.py", "--json"]'
    const wrong: Record<string, [string, string]> = {
      'post_types.story.model': ['model = "startup"', 'model = 3'],
      'post_types.story.facts_command': [command, 'facts_command = ["python3", 3]'],
    }
    for (const [field, [line, replacement]] of Object.entries(wrong)) {
      project.writeConfig(VALID + POST_TYPES.replace(line, replacement))
      expect(loadError(project.inside).message).toContain(field)
    }
    for (const empty of ['facts_command = []', 'facts_command = "  "']) {
      project.writeConfig(VALID + POST_TYPES.replace(command, empty))
      expect(loadError(project.inside).message, empty).toContain('post_types.story.facts_command')
    }
    project.writeConfig(VALID + '[post_types]\nstory = 3\n')
    expect(loadError(project.inside).message).toContain('post_types.story')
  })

  it('test_the_old_italian_name_of_the_explainer_model_says_its_new_name', () => {
    const old = POST_TYPES.replace('[post_types.topic]\nmodel = "explainer"', '[post_types.topic]\nmodel = "spiegazione"')
    project.writeConfig(VALID + old)
    const message = loadError(project.inside).message
    expect(message).toContain('post_types.topic.model')
    expect(message).toContain('«spiegazione» is now «explainer»')
  })
})

// The Providers a project gets when it chooses none.
const DEFAULT_PROVIDERS = {
  speech: 'elevenlabs',
  transcription: 'openai-compatible',
  images: 'codex',
  renderer: 'hyperframes',
}
// The section the openai-compatible Image Provider needs, once it is chosen.
const IMAGE_SECTION = `
[images.openai-compatible]
url = "http://localhost:8080"
model = "gpt-image-1"
key_env = "IMAGES_TEST_KEY"
`

describe('JoinedTest', () => {
  it('test_one_two_and_more_items', () => {
    expect(joined(['url'])).toBe('url')
    expect(joined(['url', 'model'])).toBe('url and model')
    expect(joined(['url', 'model', 'key_env'])).toBe('url, model and key_env')
  })
})

describe('ProvidersTest', () => {
  const project = projectTest()
  const file = (): string => join(project.root, 'reelforge.toml')

  it('test_without_the_table_or_a_kind_each_kind_takes_its_default', () => {
    project.writeConfig()
    expect(plain(load(project.inside).providers)).toEqual(DEFAULT_PROVIDERS)
    project.writeConfig(VALID + '\n[providers]\nimages = "openai-compatible"\n' + IMAGE_SECTION)
    expect(plain(load(project.inside).providers)).toEqual({ ...DEFAULT_PROVIDERS, images: 'openai-compatible' })
  })

  it('test_the_table_chooses_the_provider_of_each_kind', () => {
    project.writeConfig(
      VALID +
        '\n[providers]\nspeech = "openai-compatible"\ntranscription = "openai-compatible"\n' +
        'images = "openai-compatible"\nrenderer = "hyperframes"\n' +
        IMAGE_SECTION,
    )
    expect(plain(load(project.inside).providers)).toEqual({
      speech: 'openai-compatible',
      transcription: 'openai-compatible',
      images: 'openai-compatible',
      renderer: 'hyperframes',
    })
  })

  it('test_an_unknown_kind_is_refused_with_the_known_kinds', () => {
    project.writeConfig(VALID + '\n[providers]\nvideo = "hyperframes"\n')
    expect(loadError(project.inside).message).toBe(
      `${file()}: providers.video is not a kind of Provider: the ` + 'kinds are speech, transcription, images, renderer',
    )
    // A value in place of the table has no kinds either.
    project.writeConfig('providers = "elevenlabs"\n' + VALID)
    expect(loadError(project.inside).message).toBe(
      `${file()}: providers is a table of Providers by kind: the ` + 'kinds are speech, transcription, images, renderer',
    )
  })

  it('test_one_image_provider_name_is_a_list_of_one', () => {
    project.writeConfig()
    expect(load(project.inside).image_providers).toEqual(['codex'])
    project.writeConfig(VALID + '\n[providers]\nimages = "agy"\n')
    const config = load(project.inside)
    expect(config.providers.get('images')).toBe('agy')
    expect(config.image_providers).toEqual(['agy'])
  })

  it('test_images_takes_a_list_in_order_of_preference_the_first_the_default', () => {
    project.writeConfig(VALID + '\n[providers]\nimages = ["agy", "codex"]\n')
    const config = load(project.inside)
    expect(plain(config.providers)).toEqual({ ...DEFAULT_PROVIDERS, images: 'agy' })
    expect(config.image_providers).toEqual(['agy', 'codex'])
  })

  it('test_a_list_of_image_providers_takes_the_settings_of_each', () => {
    project.writeConfig(VALID + '\n[providers]\nimages = ["agy", "openai-compatible"]\n' + IMAGE_SECTION)
    const config = load(project.inside)
    expect(imageSettings(config)).toBeNull()
    expect(config.image_settings_of.get('openai-compatible')!.model).toBe('gpt-image-1')
    project.writeConfig(VALID + '\n[providers]\nimages = ["agy", "openai-compatible"]\n')
    expect(loadError(project.inside).message).toContain('images.openai-compatible is missing')
  })

  it('test_a_wrong_list_of_image_providers_is_refused_in_one_line', () => {
    for (const written of ['[]', '["agy", "agy"]', '["agy", 3]']) {
      project.writeConfig(VALID + `\n[providers]\nimages = ${written}\n`)
      expect(loadError(project.inside).message, written).toBe(
        `${file()}: providers.images is one name or a list of ` + 'names without repeats, in order of preference, among codex, ' + 'openai-compatible, agy',
      )
    }
    project.writeConfig(VALID + '\n[providers]\nimages = ["agy", "google"]\n')
    expect(loadError(project.inside).message).toBe(
      `${file()}: providers.images is «google», but the engine knows ` + 'only codex, openai-compatible, agy',
    )
  })

  it('test_only_images_takes_a_list', () => {
    project.writeConfig(VALID + '\n[providers]\nspeech = ["elevenlabs"]\n')
    expect(() => load(project.inside)).toThrow(ConfigError)
  })

  it('test_an_unknown_name_is_refused_with_the_names_of_its_kind', () => {
    for (const [written, shown] of [
      ['"google"', 'google'],
      ['3', '3'],
    ]) {
      project.writeConfig(VALID + `\n[providers]\nspeech = ${written}\n`)
      expect(loadError(project.inside).message).toBe(
        `${file()}: providers.speech is «${shown}», but the ` + 'engine knows only elevenlabs, openai-compatible',
      )
    }
  })
})

// The openai-compatible Image Provider chosen, with its settings, as a project writes them.
const IMAGE_SETTINGS = '\n[providers]\nimages = "openai-compatible"\n' + IMAGE_SECTION

describe('ImageSettingsTest', () => {
  const project = projectTest()

  it('test_the_chosen_provider_takes_its_settings_from_its_section', () => {
    project.writeConfig(VALID + IMAGE_SETTINGS + 'size = "1024x1536"\n')
    const settings = imageSettings(load(project.inside))!
    expect([settings.url, settings.model, settings.key_env, settings.size]).toEqual([
      'http://localhost:8080',
      'gpt-image-1',
      'IMAGES_TEST_KEY',
      '1024x1536',
    ])
    // The size is optional: without it the server picks.
    project.writeConfig(VALID + IMAGE_SETTINGS)
    expect(imageSettings(load(project.inside))!.size).toBeNull()
  })

  it('test_codex_needs_no_section', () => {
    project.writeConfig()
    expect(imageSettings(load(project.inside))).toBeNull()
  })

  it('test_a_missing_section_is_refused_in_one_line', () => {
    project.writeConfig(VALID + '\n[providers]\nimages = "openai-compatible"\n')
    expect(loadError(project.inside).message).toBe(
      `${join(project.root, 'reelforge.toml')}: images.openai-compatible is missing (the settings ` +
        'of the Image Provider chosen in providers.images), a table with url, model and ' +
        'key_env',
    )
  })

  it('test_a_missing_field_is_refused_in_one_line', () => {
    const meanings: Record<string, string> = {
      url: 'the address of the server, without /v1',
      model: 'the image model of the server',
      key_env: 'the name of the variable with the key',
    }
    const lines = IMAGE_SETTINGS.split(/(?<=\n)/)
    for (const [key, meaning] of Object.entries(meanings)) {
      project.writeConfig(VALID + lines.filter((line) => !line.startsWith(key)).join(''))
      expect(loadError(project.inside).message).toBe(
        `${join(project.root, 'reelforge.toml')}: images.openai-compatible.${key} is missing ` + `(${meaning}), a non-empty string`,
      )
    }
  })
})

describe('ImageSettingsInfoTest', () => {
  const project = commandProject()
  const info = (...argv: string[]) => cli(['info', ...argv], project.inside)

  it('test_info_shows_the_settings_and_never_the_key', async () => {
    project.writeConfig(VALID + IMAGE_SETTINGS)
    writeFileSync(join(project.root, '.env'), 'IMAGES_TEST_KEY=sk-secret-in-file\n')
    const previous = process.env.IMAGES_TEST_KEY
    process.env.IMAGES_TEST_KEY = 'sk-secret-value'
    try {
      const done = await info('--json')
      expect(done.exit, done.stderr).toBe(0)
      expect(JSON.parse(done.stdout).provider_settings).toEqual({
        images: { url: 'http://localhost:8080', model: 'gpt-image-1', key_env: 'IMAGES_TEST_KEY', size: null },
      })
      const people = await info()
      expect(people.exit, people.stderr).toBe(0)
      expect(people.stdout).toContain('provider images settings: url http://localhost:8080, model gpt-image-1, key in ' + 'IMAGES_TEST_KEY')
      for (const output of [done.stdout + done.stderr, people.stdout + people.stderr]) expect(output).not.toContain('sk-secret')
    } finally {
      if (previous === undefined) delete process.env.IMAGES_TEST_KEY
      else process.env.IMAGES_TEST_KEY = previous
    }
  })

  it('test_codex_has_no_settings', async () => {
    project.writeConfig()
    const done = await info('--json')
    expect(done.exit, done.stderr).toBe(0)
    expect(JSON.parse(done.stdout).provider_settings).toEqual({})
  })

  it('test_info_shows_the_settings_of_every_declared_image_provider', async () => {
    project.writeConfig(VALID + '\n[providers]\nimages = ["agy", "openai-compatible"]\n' + IMAGE_SECTION)
    let done = await info('--json')
    expect(done.exit, done.stderr).toBe(0)
    // The default (agy) has none: the settings of another declared one are under its section.
    expect(JSON.parse(done.stdout).provider_settings).toEqual({
      'images.openai-compatible': { url: 'http://localhost:8080', model: 'gpt-image-1', key_env: 'IMAGES_TEST_KEY', size: null },
    })
    expect((await info()).stdout).toContain(
      'provider images.openai-compatible settings: url http://localhost:8080, model ' + 'gpt-image-1, key in IMAGES_TEST_KEY',
    )
    // The default with settings keeps them under images, as with one name.
    project.writeConfig(VALID + '\n[providers]\nimages = ["openai-compatible", "agy"]\n' + IMAGE_SECTION)
    done = await info('--json')
    expect(Object.keys(JSON.parse(done.stdout).provider_settings)).toEqual(['images'])
  })

  it('test_info_shows_the_list_of_image_providers', async () => {
    project.writeConfig()
    const one = await info('--json')
    expect(one.exit, one.stderr).toBe(0)
    expect(JSON.parse(one.stdout).providers.images).toBe('codex')
    expect(JSON.parse(one.stdout).image_providers).toEqual(['codex'])
    expect((await info()).stdout).not.toContain('image providers:')
    project.writeConfig(VALID + '\n[providers]\nimages = ["agy", "codex"]\n')
    const several = await info('--json')
    expect(several.exit, several.stderr).toBe(0)
    expect(JSON.parse(several.stdout).providers.images).toBe('agy')
    expect(JSON.parse(several.stdout).image_providers).toEqual(['agy', 'codex'])
    const people = await info()
    expect(people.stdout).toContain('provider images: agy\n')
    expect(people.stdout).toContain('image providers: agy, codex\n')
  })
})

describe('ChecksConfigTest', () => {
  const project = projectTest()

  it('test_without_checks_or_with_empty_checks_none_are_declared', () => {
    project.writeConfig()
    expect(load(project.inside).checks).toEqual([])
    for (const section of ['[checks]\n', '[checks]\ncommands = []\n']) {
      project.writeConfig(VALID + '\n' + section)
      expect(load(project.inside).checks, section).toEqual([])
    }
  })

  it('test_declared_commands_keep_their_order', () => {
    project.writeConfig(VALID + '\n[checks]\ncommands = [["python3", "check.py"], ' + '["python3", "other.py", "--strict"]]\n')
    expect(load(project.inside).checks).toEqual([
      ['python3', 'check.py'],
      ['python3', 'other.py', '--strict'],
    ])
  })

  it('test_after_render_commands_are_read_apart_from_the_commands', () => {
    project.writeConfig(VALID + '\n[checks]\ncommands = [["python3", "check.py"]]\n' + 'after_render = [["python3", "-B", "layout.py"]]\n')
    const loaded = load(project.inside)
    expect(loaded.checks).toEqual([['python3', 'check.py']])
    expect(loaded.after_render_checks).toEqual([['python3', '-B', 'layout.py']])
    project.writeConfig(VALID + '\n[checks]\ncommands = [["python3", "check.py"]]\n')
    expect(load(project.inside).after_render_checks).toEqual([])
  })

  it('test_malformed_after_render_checks_are_refused_with_the_key', () => {
    for (const [toml, key] of [
      ['after_render = "python3 layout.py"', 'checks.after_render'],
      ['after_render = ["python3", "layout.py"]', 'checks.after_render[0]'],
      ['after_render = [["python3", ""]]', 'checks.after_render[0]'],
    ]) {
      project.writeConfig(VALID + `\n[checks]\n${toml}\n`)
      expect(loadError(project.inside).message, toml).toContain(key)
    }
  })

  it('test_malformed_checks_are_refused_with_the_key', () => {
    const wrong: Record<string, string> = {
      checks: 'checks = [["python3", "check.py"]]\n\n' + VALID,
      'checks.command': VALID + '\n[checks]\ncommand = [["python3", "check.py"]]\n',
      'checks.commands': VALID + '\n[checks]\ncommands = "python3 check.py"\n',
      'checks.commands[0]': VALID + '\n[checks]\ncommands = ["python3", "check.py"]\n',
    }
    for (const [key, toml] of Object.entries(wrong)) {
      project.writeConfig(toml)
      expect(loadError(project.inside).message, key).toContain(key)
    }
    for (const bad of ['[[]]', '[["python3", ""]]', '[["python3", "   "]]', '[["python3", 3]]']) {
      project.writeConfig(VALID + `\n[checks]\ncommands = ${bad}\n`)
      expect(loadError(project.inside).message, bad).toContain('checks.commands[0]')
    }
  })
})
