// Port of ReelForge 0.16.0 tests/test_init.py: `init` and `info`. init with the example brand
// pack writes a project the readers read; init on a configured project changes no file; init from
// the answers writes a project the engine reads; `info --json` is the resolved project, with the
// [knowledge] files and the missing ones reported. Every command runs through main() in a
// temporary folder.
//
// Left out: the facts, check and fill of the first post (other ReelForge commands), the help of
// init (forge-project's init prints its own help: the glossary terms and the page types with their
// description), and ExampleSourceTest (it runs the example source of facts).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import * as brand from '../../src/project/brand.ts'
import { BrandError } from '../../src/project/brand.ts'
import * as brandTexts from '../../src/project/brand-texts.ts'
import { imageSettings, load, states } from '../../src/project/config.ts'
import { voiceFileSection } from '../../src/project/registry.ts'
import { cleanScratch, files, plain, Project, PYTHON, readToml, scratch, writeExampleBrand } from './helpers-a.ts'

const quiet = (): void => {}
const loadBrand = (folder: string, root: string): brand.Brand => brand.load(folder, root, quiet)

describe('FirstPostTest', () => {
  const project = Project.each()

  it('test_from_an_empty_folder_init_and_the_example_facts_lead_to_a_filled_post', async () => {
    const done = await project.initExample()
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stdout).toContain('wrote reelforge.toml')
    expect(existsSync(join(project.root, 'brand/fonts/inter.woff2'))).toBe(true)
    expect(readFileSync(join(project.root, 'brand/brand.toml'), 'utf8')).toContain('mark = "brand/mark.svg"')
  })

  it('test_the_name_answer_replaces_the_name_of_the_copied_brand_pack', async () => {
    const done = await project.initExample('--name', 'My Money')
    expect(done.exit, done.stderr).toBe(0)
    const pack = loadBrand(join(project.root, 'brand'), project.root)
    expect(pack.name).toBe('My Money')
    expect(pack.mark).toBe(join(project.root, 'brand/mark.svg'))
  })

  it('test_another_brand_folder_moves_the_paths_of_the_copied_pack', async () => {
    const done = await project.initExample('--brand-folder', 'social/pack')
    expect(done.exit, done.stderr).toBe(0)
    const pack = loadBrand(join(project.root, 'social/pack'), project.root)
    expect(pack.tokens).toBe(join(project.root, 'social/pack/tokens.css'))
    expect(existsSync(pack.tokens)).toBe(true)
    expect(pack.knowledge.get('niche')).toBe(join(project.root, 'social/pack/knowledge/niche.md'))
  })

  it('test_brand_from_refuses_the_other_brand_answers', async () => {
    const done = await project.initExample('--mark', 'logo.svg', '--presenter')
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toContain('drop mark, presenter')
    expect(files(project.root).size).toBe(0)
  })
})

describe('AnswersTest', () => {
  const project = Project.each()
  const ANSWERS = {
    language: 'it',
    formats: ['reel', 'carousel'],
    name: 'Conti Chiari',
    colors: { background: '#ffffff', text: '#000000', accent: '#ff6600' },
    presenter: true,
    post_types: {
      explainer: { model: 'explainer' },
      company: { model: 'explainer', facts_command: ['python3', 'facts.py'] },
    },
    hashtags: ['#conti', '#soldi'],
    emoji: false,
    voice: 'Frasi brevi, del tu.',
    states: { drafts: 'bozze' },
  }

  it('test_the_answers_make_a_project_the_engine_reads', async () => {
    const done = await project.reelforge(['init', '--answers', project.writeAnswers(ANSWERS)])
    expect(done.exit, done.stderr).toBe(0)
    const config = load(project.root)
    expect(config.language).toBe('it')
    expect(config.formats).toEqual(['reel', 'carousel'])
    expect(states(config)).toEqual(['bozze', 'approved', 'published'])
    expect(config.post_types.get('company')!.facts_command).toEqual(['python3', 'facts.py'])
    expect(config.post_types.get('explainer')!.facts_command).toBeNull()
    const pack = loadBrand(config.brand, project.root)
    expect(pack.name).toBe('Conti Chiari')
    expect(pack.presenter).not.toBeNull()
    expect(pack.presenter!.roles.get('greet')).toBe('hello')
    expect(readFileSync(pack.tokens, 'utf8')).toContain('--color-accent: #ff6600;')
    const texts = brandTexts.load(config.brand)
    expect(texts.hashtags).toEqual(['#conti', '#soldi'])
    expect(texts.emoji).toBe(false)
    expect(readFileSync(texts.voice, 'utf8')).toContain('Frasi brevi, del tu.')
    // What the answers did not give is left to do, by name.
    expect(done.stdout).toContain('put the display font, a woff2, at brand/fonts/display.woff2')
    expect(done.stdout).toContain('draw the presenter')
  })

  it('test_without_a_mark_init_writes_no_mark_and_info_reports_none', async () => {
    let done = await project.reelforge(['init', '--answers', project.writeAnswers(ANSWERS)])
    expect(done.exit, done.stderr).toBe(0)
    expect(readToml(join(project.root, 'brand/brand.toml')).identity).not.toHaveProperty('mark')
    expect(existsSync(join(project.root, 'brand/mark.svg'))).toBe(false)
    expect(done.stdout).not.toContain('logo')
    expect(loadBrand(join(project.root, 'brand'), project.root).mark).toBeNull()
    done = await project.reelforge(['info', '--json'])
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stderr).toBe('')
    expect(JSON.parse(done.stdout).brand).not.toHaveProperty('mark')
  })

  it('test_a_mark_answer_is_written_as_given', async () => {
    writeFileSync(join(project.root, 'logo.svg'), '<svg viewBox="0 0 1 1"></svg>')
    const done = await project.reelforge(['init', '--answers', project.writeAnswers({ ...ANSWERS, mark: 'logo.svg' })])
    expect(done.exit, done.stderr).toBe(0)
    expect(loadBrand(join(project.root, 'brand'), project.root).mark).toBe(join(project.root, 'logo.svg'))
  })

  it('test_a_page_with_a_presenter_is_sent_to_the_init_presenter_skill', async () => {
    const done = await project.reelforge(['init', '--answers', project.writeAnswers(ANSWERS)])
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stdout).toContain(
      'draw the presenter with the init-presenter skill: one PNG per pose in ' +
        'brand/presenter/base/ (present, hello, explain, point, think, celebrate)',
    )
  })

  it('test_a_flag_wins_over_the_answers_file', async () => {
    const answers = project.writeAnswers(ANSWERS)
    const done = await project.reelforge(['init', '--answers', answers, '--language', 'en', '--no-presenter'])
    expect(done.exit, done.stderr).toBe(0)
    expect(load(project.root).language).toBe('en')
    expect(loadBrand(join(project.root, 'brand'), project.root).presenter).toBeNull()
    // A page without a presenter can add one later with the init-presenter skill.
    expect(done.stdout).toContain('init-presenter')
  })

  it('test_a_wrong_answer_stops_with_the_reason_and_writes_nothing', async () => {
    const cases: Record<string, [unknown, string]> = {
      fr: [{ language: 'fr', name: 'X' }, 'language is the content language'],
      'no name': [{ language: 'en' }, 'name is the brand name'],
      format: [{ language: 'en', name: 'X', formats: ['story'] }, 'formats is a list'],
      hashtag: [{ language: 'en', name: 'X', hashtags: ['nope'] }, 'hashtags is'],
      colour: [{ language: 'en', name: 'X', colors: { text: 'red' } }, 'colors.text'],
      unknown: [{ language: 'en', name: 'X', music: 'a.mp3' }, 'unknown answers: music'],
    }
    for (const [name, [answers, reason]] of Object.entries(cases)) {
      const done = await project.reelforge(['init', '--answers', project.writeAnswers(answers)])
      expect(done.exit, name).not.toBe(0)
      expect(done.stderr, name).toContain(reason)
      expect(done.stderr).not.toContain('Traceback')
      expect(files(project.root).size, name).toBe(0)
    }
  })

  it('test_a_file_in_the_way_stops_init_and_nothing_is_written', async () => {
    mkdirSync(join(project.root, 'brand'))
    writeFileSync(join(project.root, 'brand/voice.md'), 'mine')
    const done = await project.reelforge(['init', '--language', 'en', '--name', 'X'])
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toContain('brand/voice.md')
    expect(files(project.root)).toEqual(new Map([['brand/voice.md', Buffer.from('mine')]]))
  })
})

describe('ProvidersTest', () => {
  const project = Project.each()
  const DEFAULTS = {
    speech: 'elevenlabs',
    transcription: 'openai-compatible',
    images: 'codex',
    renderer: 'hyperframes',
  }
  const writtenProviders = (): Record<string, unknown> => readToml(join(project.root, 'reelforge.toml')).providers

  it('test_without_provider_answers_every_kind_takes_its_default', async () => {
    const done = await project.reelforge(['init', '--language', 'en', '--name', 'X'])
    expect(done.exit, done.stderr).toBe(0)
    expect(writtenProviders()).toEqual(DEFAULTS)
    expect(Object.keys(writtenProviders())).toEqual(Object.keys(DEFAULTS))
    expect(plain(load(project.root).providers)).toEqual(DEFAULTS)
  })

  it('test_the_answers_file_chooses_the_providers', async () => {
    const answers = project.writeAnswers({ language: 'en', name: 'X', providers: { speech: 'openai-compatible' } })
    const done = await project.reelforge(['init', '--answers', answers])
    expect(done.exit, done.stderr).toBe(0)
    expect(writtenProviders()).toEqual({ ...DEFAULTS, speech: 'openai-compatible' })
    expect(load(project.root).providers.get('speech')).toBe('openai-compatible')
  })

  it('test_a_provider_flag_wins_over_the_answers_file', async () => {
    const answers = project.writeAnswers({ language: 'en', name: 'X', providers: { speech: 'openai-compatible' } })
    const done = await project.reelforge([
      'init',
      '--answers',
      answers,
      '--speech',
      'elevenlabs',
      '--transcription',
      'openai-compatible',
      '--images',
      'codex',
      '--renderer',
      'hyperframes',
    ])
    expect(done.exit, done.stderr).toBe(0)
    expect(writtenProviders()).toEqual(DEFAULTS)
  })

  it('test_openai_compatible_images_write_their_settings_and_the_project_loads', async () => {
    const answers = project.writeAnswers({
      language: 'en',
      name: 'X',
      providers: { images: 'openai-compatible' },
      images_settings: { url: 'http://localhost:1', model: 'gpt-image-1', key_env: 'IMAGES_API_KEY' },
    })
    const done = await project.reelforge(['init', '--answers', answers, '--images-url', 'http://localhost:8080', '--images-size', '1024x1024'])
    expect(done.exit, done.stderr).toBe(0)
    const written = readToml(join(project.root, 'reelforge.toml'))
    expect(written.images).toEqual({
      'openai-compatible': { url: 'http://localhost:8080', model: 'gpt-image-1', key_env: 'IMAGES_API_KEY', size: '1024x1024' },
    })
    const config = load(project.root)
    expect(config.providers.get('images')).toBe('openai-compatible')
    expect(imageSettings(config)).toEqual({ url: 'http://localhost:8080', model: 'gpt-image-1', key_env: 'IMAGES_API_KEY', size: '1024x1024' })
  })

  it('test_openai_compatible_images_without_their_settings_stop_and_write_nothing', async () => {
    const done = await project.reelforge(['init', '--language', 'en', '--name', 'X', '--images', 'openai-compatible', '--images-url', 'http://localhost:8080'])
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toBe(
      'reelforge init: images is openai-compatible, whose settings (images_settings, or ' +
        'the --images-<setting> flags) lack model (the image model of the server) and ' +
        'key_env (the name of the variable with the key)\n',
    )
    expect(files(project.root).size).toBe(0)
  })

  it('test_the_to_do_names_the_voice_file_section_of_the_speech_provider', async () => {
    const cases: Record<string, [string[], string]> = {
      default: [[], 'elevenlabs'],
      chosen: [['--speech', 'openai-compatible'], 'openai-compatible'],
    }
    for (const [name, [argv, section]] of Object.entries(cases)) {
      const root = scratch('project-root-')
      const done = await project.reelforge(['init', '--language', 'en', '--name', 'X', ...argv], root)
      expect(done.exit, done.stderr).toBe(0)
      expect(done.stdout, name).toContain(
        `- for the voice of the reels: ${voiceFileSection(section)} (for ` +
          'example brand/knowledge/speech-voice.toml; template: ' +
          'skills/voice/speech-voice.toml of the plugin)\n',
      )
      expect(done.stdout, name).toContain(
        'the brand pack voice file, the speech_voice key of [knowledge] in ' + `brand.toml, needs the section [${section}] with `,
      )
    }
  })

  it('test_an_images_flag_drops_the_settings_of_the_file_choice', async () => {
    const answers = project.writeAnswers({
      language: 'en',
      name: 'X',
      providers: { images: 'openai-compatible' },
      images_settings: { url: 'http://localhost:1', model: 'gpt-image-1', key_env: 'IMAGES_API_KEY' },
    })
    const done = await project.reelforge(['init', '--answers', answers, '--images', 'codex'])
    expect(done.exit, done.stderr).toBe(0)
    const written = readToml(join(project.root, 'reelforge.toml'))
    expect(written.providers.images).toBe('codex')
    expect(written).not.toHaveProperty('images')
    expect(imageSettings(load(project.root))).toBeNull()
  })

  it('test_init_offers_agy_as_the_image_provider', async () => {
    const done = await project.reelforge(['init', '--language', 'en', '--name', 'X', '--images', 'agy'])
    expect(done.exit, done.stderr).toBe(0)
    const written = readToml(join(project.root, 'reelforge.toml'))
    expect(written.providers.images).toBe('agy')
    expect(written).not.toHaveProperty('images')
    expect(load(project.root).image_providers).toEqual(['agy'])
  })

  it('test_init_takes_one_image_provider_and_writes_nothing_with_a_list', async () => {
    const answers = project.writeAnswers({ language: 'en', name: 'X', providers: { images: ['agy', 'codex'] } })
    const done = await project.reelforge(['init', '--answers', answers])
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toBe(
      'reelforge init: providers.images takes one Image Provider here: add the others ' +
        'later to providers.images of reelforge.toml, in order of preference\n',
    )
    expect(files(project.root).size).toBe(0)
  })

  it('test_an_empty_or_non_string_image_setting_stops_in_init', async () => {
    const cases: Record<string, [unknown, string, string]> = {
      empty: ['', 'url', 'the address of the server, without /v1'],
      number: [5, 'model', 'the image model of the server'],
      optional: [' ', 'size', 'the size of the images, like 1024x1024'],
    }
    for (const [name, [value, key, what]] of Object.entries(cases)) {
      const settings = { url: 'http://x', model: 'm', key_env: 'K', [key]: value }
      const answers = project.writeAnswers({ language: 'en', name: 'X', providers: { images: 'openai-compatible' }, images_settings: settings })
      const done = await project.reelforge(['init', '--answers', answers])
      expect(done.exit, name).not.toBe(0)
      expect(done.stderr).toBe(`reelforge init: images_settings.${key} (${what}) is a non-empty string\n`)
      expect(files(project.root).size).toBe(0)
    }
  })

  it('test_image_settings_that_are_not_a_table_of_its_settings_stop_in_init', async () => {
    for (const [name, settings] of Object.entries({ 'unknown key': { host: 'h' }, 'extra key': { url: 'u', x: 'y' } })) {
      const answers = project.writeAnswers({ language: 'en', name: 'X', providers: { images: 'openai-compatible' }, images_settings: settings })
      const done = await project.reelforge(['init', '--answers', answers])
      expect(done.exit, name).not.toBe(0)
      expect(done.stderr).toBe('reelforge init: images_settings is a table with url, model, key_env, size\n')
      expect(files(project.root).size).toBe(0)
    }
  })

  it('test_image_settings_for_a_provider_without_settings_stop_and_write_nothing', async () => {
    const done = await project.reelforge(['init', '--language', 'en', '--name', 'X', '--images-url', 'http://localhost:8080'])
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toBe('reelforge init: images_settings are the settings of openai-compatible, but images ' + 'is codex, which has none\n')
    expect(files(project.root).size).toBe(0)
  })

  it('test_an_unknown_kind_or_name_stops_with_the_accepted_ones_and_writes_nothing', async () => {
    const cases: Record<string, [string[], string]> = {
      'kind in the file': [
        ['--answers', project.writeAnswers({ providers: { music: 'suno' } })],
        'providers.music is not a kind of Provider: the kinds are speech, transcription, images, renderer',
      ],
      'name in the file': [
        ['--answers', project.writeAnswers({ providers: { speech: 'google' } })],
        'providers.speech is «google», but the engine knows only elevenlabs, openai-compatible',
      ],
      'name in a flag': [['--renderer', 'remotion'], 'providers.renderer is «remotion», but the engine knows only hyperframes'],
    }
    for (const [name, [argv, reason]] of Object.entries(cases)) {
      const done = await project.reelforge(['init', '--language', 'en', '--name', 'X', ...argv])
      expect(done.exit, name).not.toBe(0)
      expect(done.stderr).toBe(`reelforge init: ${reason}\n`)
      expect(files(project.root).size).toBe(0)
    }
  })
})

describe('ConfiguredTest', () => {
  const project = Project.each()

  it('test_init_on_a_configured_project_prints_it_and_changes_no_file', async () => {
    expect((await project.initExample()).exit).toBe(0)
    mkdirSync(join(project.root, 'posts'))
    const before = files(project.root)
    for (const cwd of [project.root, join(project.root, 'posts')]) {
      const done = await project.reelforge(['init', '--language', 'it', '--name', 'Other'], cwd)
      expect(done.exit, done.stderr).toBe(0)
      expect(done.stdout).toContain('already exists: init changes no file')
      expect(done.stdout).toContain('language = "en"')
      expect(done.stdout).toContain('name = "Plain Money"')
      expect(files(project.root)).toEqual(before)
    }
  })
})

describe('InfoTest', () => {
  const project = Project.each()

  it('test_info_json_is_the_resolved_project', async () => {
    // The three formats, as init wrote them before the Page Type Presets.
    expect((await project.initExample('--formats', 'reel,carousel,image')).exit).toBe(0)
    const done = await project.reelforge(['info', '--json'])
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stderr).toBe('')
    const found = JSON.parse(done.stdout)
    const root = project.root
    expect(found.info_version).toBe(1)
    expect(found.root).toBe(root)
    expect(found.config).toBe(`${root}/reelforge.toml`)
    expect(found.folders).toEqual({
      content: `${root}/content`,
      renders: `${root}/out`,
      examples: `${root}/examples`,
      brand: `${root}/brand`,
      reference: null,
    })
    expect(found.states.drafts).toEqual({ name: 'drafts', path: `${root}/content/drafts` })
    expect(Object.keys(found.states)).toEqual(['drafts', 'approved', 'published'])
    // The page as before the Page Type Presets, plus the preset (PageTypeTest).
    const { preset, ...page } = found.page
    expect(page).toEqual({ type: 'educational', language: 'en', formats: ['reel', 'carousel', 'image'] })
    expect(preset).toBeDefined()
    expect(found.post_types.explainer.model).toBe('explainer')
    expect(found.post_types.explainer.facts_command[0]).toBe(PYTHON)
    expect(found.brand).toEqual({
      name: 'Plain Money',
      file: `${root}/brand/brand.toml`,
      voice: `${root}/brand/voice.md`,
      presenter: false,
      layouts: {},
      min_compositions: null,
    })
    expect(found.knowledge).toEqual({
      voice: { path: `${root}/brand/voice.md`, exists: true },
      niche: { path: `${root}/brand/knowledge/niche.md`, exists: true },
    })
  })

  it('test_apart_from_the_preset_an_educational_project_gives_the_info_of_before', async () => {
    // The project init wrote before the Page Type Presets: the three formats.
    expect((await project.initExample('--formats', 'reel,carousel,image')).exit).toBe(0)
    const done = await project.reelforge(['info', '--json'])
    expect(done.exit, done.stderr).toBe(0)
    const found = JSON.parse(done.stdout)
    delete found.page.preset
    const root = project.root
    // Every field of `info --json` before the Page Type Presets, with its value. The engine is
    // the version of ReelForge this package reads: 0.16.0.
    expect(found).toEqual({
      info_version: 1,
      engine: '0.16.0',
      root,
      config: `${root}/reelforge.toml`,
      folders: {
        content: `${root}/content`,
        renders: `${root}/out`,
        examples: `${root}/examples`,
        brand: `${root}/brand`,
        reference: null,
      },
      states: {
        drafts: { name: 'drafts', path: `${root}/content/drafts` },
        approved: { name: 'approved', path: `${root}/content/approved` },
        published: { name: 'published', path: `${root}/content/published` },
      },
      page: { type: 'educational', language: 'en', formats: ['reel', 'carousel', 'image'] },
      post_types: {
        explainer: {
          model: 'explainer',
          facts_command: [PYTHON, join(project.examples, 'facts/from_file.py'), join(project.examples, 'facts/facts.json')],
        },
      },
      providers: { speech: 'elevenlabs', transcription: 'openai-compatible', images: 'codex', renderer: 'hyperframes' },
      image_providers: ['codex'],
      provider_settings: {},
      brand: {
        name: 'Plain Money',
        file: `${root}/brand/brand.toml`,
        voice: `${root}/brand/voice.md`,
        presenter: false,
        layouts: {},
        min_compositions: null,
      },
      knowledge: {
        voice: { path: `${root}/brand/voice.md`, exists: true },
        niche: { path: `${root}/brand/knowledge/niche.md`, exists: true },
      },
      reader_test: null,
    })
  })

  it('test_info_shows_the_provider_of_each_kind', async () => {
    expect((await project.initExample()).exit).toBe(0)
    let done = await project.reelforge(['info', '--json'])
    expect(done.exit, done.stderr).toBe(0)
    expect(JSON.parse(done.stdout).providers).toEqual({
      speech: 'elevenlabs',
      transcription: 'openai-compatible',
      images: 'codex',
      renderer: 'hyperframes',
    })
    const settings = join(project.root, 'reelforge.toml')
    writeFileSync(settings, readFileSync(settings, 'utf8').replace('speech = "elevenlabs"', 'speech = "openai-compatible"'))
    done = await project.reelforge(['info', '--json'])
    expect(done.exit, done.stderr).toBe(0)
    expect(JSON.parse(done.stdout).providers.speech).toBe('openai-compatible')
    // The same, for people.
    done = await project.reelforge(['info'])
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stdout).toContain('provider speech: openai-compatible')
    expect(done.stdout).toContain('provider renderer: hyperframes')
    // A name the engine does not know stops the command with one line.
    writeFileSync(settings, readFileSync(settings, 'utf8').replace('speech = "openai-compatible"', 'speech = "google"'))
    done = await project.reelforge(['info', '--json'])
    expect(done.exit).not.toBe(0)
    expect(done.stdout).toBe('')
    expect(done.stderr).toBe(`${settings}: providers.speech is «google», but the engine knows only elevenlabs, ` + 'openai-compatible\n')
  })

  it('test_a_missing_knowledge_file_is_reported_and_info_still_answers', async () => {
    expect((await project.initExample()).exit).toBe(0)
    const pack = join(project.root, 'brand/brand.toml')
    writeFileSync(pack, readFileSync(pack, 'utf8') + 'lessons = "content/lessons.md"\nvoice = "brand/knowledge/presenter.md"\n')
    let done = await project.reelforge(['info', '--json'])
    expect(done.exit, done.stderr).toBe(0)
    const root = project.root
    expect(JSON.parse(done.stdout).knowledge).toEqual({
      voice: { path: `${root}/brand/knowledge/presenter.md`, exists: false },
      niche: { path: `${root}/brand/knowledge/niche.md`, exists: true },
      lessons: { path: `${root}/content/lessons.md`, exists: false },
    })
    expect(done.stderr).toContain(`knowledge.lessons: ${root}/content/lessons.md does not exist`)
    expect(done.stderr).toContain('knowledge.voice:')
    // The same, for people.
    done = await project.reelforge(['info'])
    expect(done.exit).toBe(0)
    expect(done.stdout).toContain(`knowledge lessons: ${root}/content/lessons.md`)
    expect(done.stderr).toContain('lessons')
  })

  it('test_without_a_config_info_stops_with_one_line', async () => {
    const done = await project.reelforge(['info', '--json'])
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toContain('reelforge.toml is missing')
    expect(done.stderr).not.toContain('Traceback')
    expect(done.stdout).toBe('')
  })
})

describe('PageTypeTest', () => {
  const project = Project.each()
  // The educational preset, as the spec of the page types gives it: today's behaviour.
  const EDUCATIONAL = {
    model: 'explainer',
    post_type: 'explainer',
    formats: ['reel', 'carousel'],
    critiques: ['copywriter', 'substance', 'find-meme', 'director', 'reel-critic'],
    metric: 'saves',
  }
  // The promotional preset, as the spec of the page types gives it.
  const PROMOTIONAL = {
    model: 'promo',
    post_type: 'promo',
    formats: ['reel', 'carousel'],
    critiques: ['copywriter', 'substance', 'director', 'reel-critic'],
    metric: 'profile_visits',
  }
  const pick = (preset: Record<string, unknown>, keys: object): Record<string, unknown> =>
    Object.fromEntries(Object.keys(keys).map((key) => [key, preset[key]]))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const info = async (): Promise<any> => {
    const done = await project.reelforge(['info', '--json'])
    expect(done.exit, done.stderr).toBe(0)
    return JSON.parse(done.stdout)
  }
  const emptyRoot = (): void => {
    for (const entry of readdirSync(project.root)) rmSync(join(project.root, entry), { recursive: true, force: true })
  }

  it('test_info_gives_the_educational_preset', async () => {
    expect((await project.initExample()).exit).toBe(0)
    const preset = (await info()).page.preset
    expect(pick(preset, EDUCATIONAL)).toEqual(EDUCATIONAL)
    expect(Object.keys(preset)).toEqual(['description', 'model', 'post_type', 'formats', 'critiques', 'copy_rules', 'metric'])
    expect(preset.copy_rules.length).toBeGreaterThan(0)
    expect(preset.copy_rules.every((rule: unknown) => typeof rule === 'string' && rule)).toBe(true)
    expect(preset.description).toBeTruthy()
    expect(preset.description).not.toContain('\n')
  })

  it('test_info_gives_the_promotional_preset', async () => {
    expect((await project.initExample('--page-type', 'promotional')).exit).toBe(0)
    const page = (await info()).page
    expect(page.type).toBe('promotional')
    const preset = page.preset
    expect(pick(preset, PROMOTIONAL)).toEqual(PROMOTIONAL)
    expect(preset.copy_rules.some((rule: string) => rule.includes('CTA'))).toBe(true)
    expect(preset.description).toBeTruthy()
    expect(preset.description).not.toContain('\n')
    // Left out: init --help offering it with that description (forge-project's own help).
  })

  it('test_init_writes_the_promotional_formats_and_post_type', async () => {
    const ways: Record<string, string[]> = {
      answers: ['--answers', project.writeAnswers({ language: 'en', name: 'X', page_type: 'promotional' })],
      flag: ['--language', 'en', '--name', 'X', '--page-type', 'promotional'],
    }
    for (const [way, argv] of Object.entries(ways)) {
      emptyRoot()
      const done = await project.reelforge(['init', ...argv])
      expect(done.exit, `${way}: ${done.stderr}`).toBe(0)
      const written = readToml(join(project.root, 'reelforge.toml'))
      expect(written.page.type).toBe('promotional')
      expect(written.page.formats).toEqual(['reel', 'carousel'])
      expect(written.post_types).toEqual({ promo: { model: 'promo' } })
    }
  })

  it('test_without_page_formats_the_preset_formats_apply', async () => {
    expect((await project.initExample('--formats', 'image')).exit).toBe(0)
    const settings = join(project.root, 'reelforge.toml')
    expect((await info()).page.formats).toEqual(['image'])
    writeFileSync(settings, readFileSync(settings, 'utf8').replace('formats = ["image"]\n', ''))
    expect(readFileSync(settings, 'utf8')).not.toContain('formats')
    expect((await info()).page.formats).toEqual(['reel', 'carousel'])
  })

  it('test_init_writes_the_formats_and_the_post_type_of_the_preset', async () => {
    const ways: Record<string, string[]> = {
      answers: ['--answers', project.writeAnswers({ language: 'en', name: 'X', page_type: 'educational' })],
      flag: ['--language', 'en', '--name', 'X', '--page-type', 'educational'],
    }
    for (const [way, argv] of Object.entries(ways)) {
      emptyRoot()
      const done = await project.reelforge(['init', ...argv])
      expect(done.exit, `${way}: ${done.stderr}`).toBe(0)
      const written = readToml(join(project.root, 'reelforge.toml'))
      expect(written.page.type).toBe('educational')
      expect(written.page.formats).toEqual(['reel', 'carousel'])
      expect(written.post_types).toEqual({ explainer: { model: 'explainer' } })
    }
  })

  it('test_init_writes_the_meme_formats_and_post_type_and_info_gives_the_meme_preset', async () => {
    const done = await project.reelforge(['init', '--language', 'en', '--name', 'X', '--page-type', 'meme'])
    expect(done.exit, done.stderr).toBe(0)
    const written = readToml(join(project.root, 'reelforge.toml'))
    expect(written.page.type).toBe('meme')
    expect(written.page.formats).toEqual(['image', 'reel'])
    expect(written.post_types).toEqual({ meme: { model: 'meme' } })
    // The meme preset, as the spec of the page types gives it: no substance, there are no
    // facts; the hook is the punchline and the caption is short.
    const preset = (await info()).page.preset
    expect(pick(preset, EDUCATIONAL)).toEqual({
      model: 'meme',
      post_type: 'meme',
      formats: ['image', 'reel'],
      critiques: ['copywriter', 'find-meme', 'director', 'reel-critic'],
      metric: 'shares',
    })
    const rules = preset.copy_rules.join(' ').toLowerCase()
    expect(rules).toContain('punchline')
    expect(rules).toContain('short')
    expect(preset.description).toBeTruthy()
    expect(preset.description).not.toContain('\n')
  })

  it('test_an_unknown_page_type_stops_with_one_line_naming_the_accepted_ones', async () => {
    expect((await project.initExample()).exit).toBe(0)
    const settings = join(project.root, 'reelforge.toml')
    writeFileSync(settings, readFileSync(settings, 'utf8').replace('type = "educational"', 'type = "news"'))
    const done = await project.reelforge(['info', '--json'])
    expect(done.exit).not.toBe(0)
    expect(done.stdout).toBe('')
    expect(done.stderr).toBe(`${settings}: page.type is «news», but the engine can only make ` + 'educational, meme, news-recap, promotional\n')
  })

  it('test_init_refuses_an_unknown_page_type_and_writes_nothing', async () => {
    const done = await project.reelforge(['init', '--language', 'en', '--name', 'X', '--page-type', 'news'])
    expect(done.exit).not.toBe(0)
    expect(done.stderr).toBe('reelforge init: page_type is «news», but the engine makes ' + 'educational, meme, news-recap, promotional\n')
    expect(files(project.root).size).toBe(0)
  })

  it('test_a_post_type_without_a_model_takes_the_model_of_the_preset', async () => {
    const done = await project.reelforge(['init', '--language', 'en', '--name', 'X', '--post-type', 'company', '--facts-command', 'news=python3 news.py'])
    expect(done.exit, done.stderr).toBe(0)
    const written = readToml(join(project.root, 'reelforge.toml'))
    expect(written.post_types).toEqual({
      company: { model: 'explainer' },
      news: { model: 'explainer', facts_command: 'python3 news.py' },
    })
  })
})

describe('KnowledgeTableTest', () => {
  afterEach(cleanScratch)

  const loadKnowledge = (knowledge: string): brand.Brand => {
    const folder = scratch('project-knowledge-')
    writeExampleBrand(folder)
    const source = readFileSync(join(folder, 'brand.toml'), 'utf8')
    const head = source.split('[knowledge]')[0]
    writeFileSync(join(folder, 'brand.toml'), head + knowledge)
    return loadBrand(folder, '/project')
  }

  it('test_keys_resolve_from_the_project_root_and_unknown_keys_are_allowed', () => {
    const pack = loadKnowledge('[knowledge]\nswipe = "notes/swipe.md"\nmy_own = "/abs/file.md"\n')
    expect(plain(pack.knowledge)).toEqual({ swipe: '/project/notes/swipe.md', my_own: '/abs/file.md' })
  })

  it('test_without_the_table_there_is_no_knowledge', () => {
    expect(loadKnowledge('').knowledge.size).toBe(0)
  })

  it('test_a_wrong_entry_names_itself', () => {
    for (const [knowledge, reason] of [
      ['[knowledge]\nlessons = 3\n', 'knowledge.lessons is a file or folder'],
      ['[knowledge]\nlessons = ""\n', 'knowledge.lessons is a file or folder'],
      ['[[knowledge]]\nlessons = "lessons.md"\n', 'knowledge is a table'],
      ['[knowledge]\n"Bad Key" = "x.md"\n', 'knowledge.Bad Key is not a key'],
    ]) {
      let error: unknown
      try {
        loadKnowledge(knowledge!)
      } catch (caught) {
        error = caught
      }
      expect(error, knowledge).toBeInstanceOf(BrandError)
      expect((error as Error).message).toContain(reason)
    }
  })
})
