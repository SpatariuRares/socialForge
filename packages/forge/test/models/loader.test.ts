// The loader of a brand pack's models and blocks written in TypeScript and JavaScript: what it
// loads (test/fixtures/pack), the rules of its folders and the errors that are not ReelForge's
// (a Python module, two modules of one name, a module that does not load). The errors ReelForge
// also has are in contracts/models/golden/loader.json (golden.test.ts).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as models from '../../src/models/index.ts'
import { composed, firstScene, imageSlide, loadBlocks, loadModels, modelOf, openScope, part, reelSeconds, written, fill } from '../../src/models/index.ts'
import { fixture } from './helpers.ts'

const post = (root: string, cf: string, copy: object, facts?: object, files: Record<string, string> = {}): void => {
  const folder = join(root, 'content/drafts', cf)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'copy.json'), JSON.stringify(copy))
  if (facts) writeFileSync(join(folder, 'facts.json'), JSON.stringify(facts))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text)
}

const write = (root: string, files: Record<string, string>): void => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, '..'), { recursive: true })
    writeFileSync(join(root, name), text)
  }
}

const MEME_COPY = {
  name: 'Memes',
  hook: 'A hook? 😅',
  emoji: '😅',
  reel_seconds: 30,
  caption: 'A caption.',
  slides: [
    { kind: 'meme', image: 'meme.png', title: 'When the build passes on the first try' },
    { tag: 'Why', title: 'It happens', text: 'Once a year, more or less.' },
  ],
}

describe('a brand pack in TypeScript and JavaScript', () => {
  it('loads its models (.ts, .js) and blocks (.ts, .mjs), with a relative import', async () => {
    const scope = await openScope(fixture('pack'))
    expect(scope.models.map((model) => model.name)).toEqual(['explainer-meme', 'startup'])
    expect(scope.catalog.names()).toEqual(['cover', 'fact', 'image', 'list', 'number', 'photo', 'point', 'question', 'scene3d', 'who', 'closing', 'hook', 'meme'])
    expect(scope.catalog.get('meme').folder).toBe(join(scope.config.root, 'brand/blocks/meme'))
    expect(models.allModels(scope).map((model) => model.name)).toEqual(['explainer-meme', 'startup', 'explainer'])
    // 30 s, not vitest's 5: the first openScope of the file has jiti transpile this package's whole
    // TypeScript entry (the alias of @social-forge/models), about 0.25 s idle and over 1 s with 12
    // runs at once; the later tests reuse jiti's cache and take ~10 ms. The fixture is copied into
    // a root of its own and the loader is one per worker, so nothing races: only the time grows.
  }, 30_000)

  it('composes with the default model of the brand pack and its meme block', async () => {
    const root = fixture('pack')
    post(root, 'memes', MEME_COPY, undefined, { 'meme.png': 'png' })
    const scope = await openScope(root)
    const found = composed('memes', scope)
    expect(modelOf(found, scope).name).toBe('explainer-meme')
    const model = modelOf(found, scope)
    const slides = model.carousel(found, scope)
    expect(slides.map((slide) => slide.get('kind'))).toEqual(['meme', 'point', 'closing'])
    expect(slides[0]!.get('cover')).toBe(true)
    // The meme stays 4 seconds (the image block's), the point 4, the closing 2.5: a float.
    expect(reelSeconds(model, found, scope)).toBe(10.5)
    expect(firstScene(found, scope)).toBe(4n)
    const html = written(scope.catalog.get('meme'), part(scope.catalog.get('meme'), 'hyperframes', 'carousel', 'html', scope), slides[0]!, fill(scope, 'carousel', root, found))
    expect(html).toContain('When the build passes on the first try')
    expect(html).toContain('assets/illustrations/meme.png')
  })

  it('stops with the rules of the meme block', async () => {
    const root = fixture('pack')
    post(root, 'memes', { ...MEME_COPY, slides: [{ kind: 'meme', image: 'meme.gif', title: 'A title that is far too long to fit on two lines of the cover' }] }, undefined, { 'meme.gif': 'gif' })
    const scope = await openScope(root)
    expect(() => composed('memes', scope)).toThrow(
      'the slides of Memes do not work:\nslide 1 (A title that is far too long to fit on two lines of the cover): «title» over 10 words\n' +
        'slide 1 (A title that is far too long to fit on two lines of the cover): «title» over 45 characters, it does not fit two lines',
    )
  })

  it('runs a JavaScript model and a block whose length reads the hook', async () => {
    const root = fixture('pack')
    post(root, 'lumen', { format: 'startup', hook: 'Lamps that switch on by themselves? Here is how. 💡', slides: [{ kind: 'who' }] })
    const scope = await openScope(root)
    // A post whose format is not a built-in model: the default model (as ReelForge).
    expect(modelOf(new Map([['format', 'startup']]), scope).name).toBe('explainer-meme')
    const startup = scope.models.find((model) => model.name === 'startup')!
    const found = startup.compose('lumen', join(root, 'content/drafts/lumen'), (await import('../../src/project/index.ts')).pyjson.loads(JSON.stringify({ hook: 'Lamps that switch on by themselves? Here is how. 💡', slides: [{ kind: 'who' }] })) as models.PyDict, scope)
    expect(found.get('hook_text')).toBe('Lamps that switch on by themselves? Here is how.')
    // 9 words at 3.5 a second, plus one: 3.6 seconds; then the closing, 2.5.
    expect(reelSeconds(startup, found, scope)).toBe(6.1)
    expect(imageSlide(startup, found, scope).get('kind')).toBe('who')
    expect(() => startup.compose('lumen', root, new Map<string, models.Py>([['hook', 'x'], ['slides', [new Map([['kind', 'list']])]]]), scope)).toThrow('copy.json of lumen: 1 slides of unknown kind')
  })

  it('sees a changed module when a Scope is opened again', async () => {
    const root = fixture('pack')
    expect((await openScope(root)).catalog.get('closing').seconds!(new Map(), new Map(), null as never)).toBe(2.5)
    write(root, { 'brand/blocks/closing/index.ts': "import { block } from '@social-forge/models'\nexport const BLOCK = block({ name: 'closing', seconds: () => 3n })\n" })
    expect((await openScope(root)).catalog.get('closing').seconds!(new Map(), new Map(), null as never)).toBe(3n)
  })
})

describe('the rules of the folders', () => {
  it('stops on a Python model or block that has no TypeScript or JavaScript twin', async () => {
    const root = fixture('pack')
    write(root, { 'brand/models/old.py': 'MODEL = None\n' })
    await expect(loadModels(join(root, 'brand/models'))).rejects.toThrow(/^model old is Python: convert it to \.ts$/)
    write(root, { 'brand/blocks/where/__init__.py': 'BLOCK = None\n' })
    await expect(loadBlocks(join(root, 'brand/blocks'))).rejects.toThrow(/^block where is Python: convert it to \.ts$/)
  })

  it('uses the TypeScript twin of a Python module and ignores the Python one', async () => {
    const root = fixture('pack')
    write(root, { 'brand/models/explainer_meme.py': 'raise SystemExit(1)\n', 'brand/blocks/meme/__init__.py': 'raise SystemExit(1)\n' })
    const warned: string[] = []
    const scope = await openScope(root, { warn: (line) => warned.push(line) })
    expect(scope.models.map((model) => model.name)).toEqual(['explainer-meme', 'startup'])
    expect(scope.catalog.has('meme')).toBe(true)
    expect(warned.sort()).toEqual([
      expect.stringMatching(/^blocks\/meme\/__init__\.py ignored: blocks\/meme\/index\.(ts|js|mjs) is used$/),
      expect.stringMatching(/^models\/explainer_meme\.py ignored: models\/explainer_meme\.(ts|js|mjs) is used$/),
    ])
  })

  it('says the warnings of brand.toml as ReelForge does', async () => {
    const root = fixture('pack')
    const file = join(root, 'brand/brand.toml')
    writeFileSync(file, readFileSync(file, 'utf8').replace('[style]\n', '[style]\nsfx = "sfx"\n'))
    const warned: string[] = []
    await openScope(root, { warn: (line) => warned.push(line) })
    expect(warned).toEqual([`${file}: built-in effects are omitted until explicit [style.sfx_roles] entries map roles to your files; add an empty [style.sfx_roles] table to opt out`])
  })

  it('stops on two modules of one name', async () => {
    const root = fixture('pack')
    write(root, { 'brand/models/startup.ts': "export const MODEL = 1\n", 'brand/blocks/hook/index.ts': "export const BLOCK = 1\n" })
    await expect(loadModels(join(root, 'brand/models'))).rejects.toThrow(`${join(root, 'brand/models/startup')}: model startup has startup.ts and startup.js, keep one`)
    await expect(loadBlocks(join(root, 'brand/blocks'))).rejects.toThrow(`${join(root, 'brand/blocks/hook/index')}: block hook has index.ts and index.mjs, keep one`)
  })

  it('stops on a module that does not load, naming it, on one line', async () => {
    const root = fixture('pack')
    write(root, { 'brand/models/broken.ts': "throw new Error('no\\nmore')\n" })
    await expect(loadModels(join(root, 'brand/models'))).rejects.toThrow(`${join(root, 'brand/models/broken.ts')}: cannot be loaded (no)`)
    rmSync(join(root, 'brand/models/broken.ts'))
    write(root, { 'brand/models/syntax.ts': 'export const MODEL = (\n' })
    await expect(loadModels(join(root, 'brand/models'))).rejects.toThrow(new RegExp(`^${join(root, 'brand/models/syntax.ts')}: cannot be loaded \\(`))
  })

  it('skips type declarations, other files and folders without an index', async () => {
    const root = fixture('pack')
    write(root, { 'brand/models/types.d.ts': 'export type X = 1\n', 'brand/models/notes.md': 'x', 'brand/blocks/drafts/notes.md': 'x', 'brand/blocks/readme.txt': 'x' })
    const scope = await openScope(root)
    expect(scope.models.map((model) => model.name)).toEqual(['explainer-meme', 'startup'])
    expect(scope.catalog.has('drafts')).toBe(false)
  })

  it('throws the error of the models only when they are needed, as ReelForge', async () => {
    const root = fixture('pack')
    write(root, { 'brand/models/old.py': 'MODEL = None\n' })
    post(root, 'plain', { ...MEME_COPY, format: 'explainer', slides: [{ tag: 'Why', title: 'It happens', text: 'Once a year.' }] })
    const scope = await openScope(root)
    expect(composed('plain', scope).get('hook_text')).toBe('A hook?')
    expect(() => modelOf(new Map(), scope)).toThrow('model old is Python: convert it to .ts')
    expect(() => scope.models).toThrow('model old is Python: convert it to .ts')
  })

  it('throws the error of the blocks when the catalog is first read', async () => {
    const root = fixture('pack')
    write(root, { 'brand/blocks/where/__init__.py': 'BLOCK = None\n' })
    post(root, 'plain', { format: 'explainer', name: 'x' })
    const scope = await openScope(root)
    expect(() => composed('plain', scope)).toThrow('copy.json of plain without hook, emoji, slides, caption, reel_seconds')
    expect(() => scope.catalog).toThrow('block where is Python: convert it to .ts')
  })
})

describe('the public API', () => {
  // The 19 names the brand packs import from ReelForge, by their name here.
  const NAMES = [
    'model',
    'block',
    'variable',
    'fill',
    'sound',
    'standardFill',
    'readingScene',
    'hookSize',
    'postFolder',
    'postFolders',
    'project',
    'slug',
    'EXPLAINER_FIELDS',
    'EXPLAINER',
    'requireFields',
    'withSlides',
    'check',
    'image',
    'tooLong',
  ]

  it('has every name a brand pack uses', () => {
    for (const name of NAMES) expect(models, name).toHaveProperty(name)
    expect(models.EXPLAINER.name).toBe('explainer')
    expect(models.EXPLAINER_FIELDS).toEqual(['name', 'hook', 'emoji', 'slides', 'caption', 'reel_seconds'])
    expect(models.image.BLOCK.name).toBe('image')
    expect(models.hookSize('x'.repeat(59))).toBe(88n)
    expect(models.slug('Équité & Co')).toBe('quit-co')
    expect(models.variable('a', 'b', 'c')).toEqual({ id: 'a', type: 'string', label: 'b', default: 'c' })
    expect(models.sound('s', '', 0.5, 1n)).toEqual({ id: 's', src: '', seconds: 0.5, volume: 1n, at: 0n, fadeIn: null, fadeOut: null, role: null })
  })

  it('refuses a field Model or Block does not have', () => {
    expect(() => models.model({ name: 'x', carousel: () => [], reel: () => [], compose: (cf: string, saved: string, copy: models.PyDict) => copy, musicTrack: 4 } as never)).toThrow(
      'Model(music_track=…) is the old style, music_track is gone',
    )
    expect(() => models.model({ name: 'x', carousel: () => [], reel: () => [], compose: (cf: string, saved: string, copy: models.PyDict) => copy, colour: 1 } as never)).toThrow('Model(colour=…): Model has no field colour')
    expect(() => models.block({ name: 'x', colour: 1 } as never)).toThrow('Block(colour=…): Block has no field colour')
  })
})
