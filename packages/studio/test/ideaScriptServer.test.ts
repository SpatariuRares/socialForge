import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import type { IdeaLakePaths } from '../shared/setup'

let scratch: string
let server: Server
let url: string

const SEED = 'Modelli/Bozza - Seed round.md'
const SEED_NOTE = [
  '---',
  'tipo: idea',
  'tags: [spati, idea]',
  'formato: Da decidere',
  'formato_proposto: Reel',
  'stato: Bozza',
  'fonte: "https://example.org/seed"',
  'created: 2026-11-01',
  'updated: 2026-11-02',
  '---',
  '',
  '# Seed round',
  '',
  'Research.',
  '',
].join('\n')

/** The vault's two templates, as they are. */
const REEL_TEMPLATE = [
  '---',
  'tipo: template',
  'updated: 2026-12-14',
  '---',
  '',
  '# {{title}}',
  '',
  '- Canale: Spati | Spati Chill',
  '- Tema:',
  '- Format: Spiegato in 60 secondi',
  '- Uscita prevista:',
  '',
  '## Gancio (primi 3 secondi)',
  '',
  '## Cosa è successo',
  '',
  '## Perché conta',
  '',
  '## Cosa aspettarsi',
  '',
  '## Fonti',
  '',
  '-',
  '',
].join('\n')
const CAROUSEL_TEMPLATE = [
  '---',
  'tipo: template',
  'updated: 2026-12-14',
  '---',
  '',
  '# {{title}}',
  '',
  '- Canale: Spati | Spati Chill',
  '- Rubrica:',
  '- Uscita prevista:',
  '',
  '## Slide',
  '',
  '1. Copertina:',
  '2.',
  '3.',
  '7. Chiusura e invito a seguire',
  '',
  '## Fonti',
  '',
  '-',
  '',
].join('\n')

const vault = (path = '') => join(scratch, 'Vault', ...path.split('/').filter(Boolean))
const ideas = (path = '') => vault(`Spati/Idee/${path}`)
const onDisk = (file: string) => readFile(file, 'utf8')

const PATHS = (): IdeaLakePaths => ({
  vault: vault(),
  ideas: ideas(),
  reelScripts: vault('Spati/Reel/Copioni'),
  carouselScripts: vault('Spati/Caroselli/Copioni'),
  reelTemplate: vault('Templates/Spati - Video breve.md'),
  carouselTemplate: vault('Templates/Spati - Carosello.md'),
})

async function start(paths: IdeaLakePaths) {
  server = createStudioServer({ staticDir: join(scratch, 'public'), ideaLake: paths, today: () => '2030-01-02' })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-script-')))
  await mkdir(ideas('Modelli'), { recursive: true })
  await mkdir(vault('Spati/Reel/Copioni'), { recursive: true })
  await mkdir(vault('Spati/Caroselli/Copioni'), { recursive: true })
  await mkdir(vault('Templates'), { recursive: true })
  await writeFile(ideas(SEED), SEED_NOTE)
  await writeFile(vault('Templates/Spati - Video breve.md'), REEL_TEMPLATE)
  await writeFile(vault('Templates/Spati - Carosello.md'), CAROUSEL_TEMPLATE)
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

const version = async (path: string) => (await (await fetch(`${url}/api/ideas/note?path=${encodeURIComponent(path)}`)).json()).version as string

const toScript = async (format?: string, path = SEED) => {
  const response = await fetch(`${url}/api/ideas/stage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path, version: await version(path), stage: 'Copione', ...(format !== undefined && { answers: { format } }) }),
  })
  return { status: response.status, body: await response.json() }
}

/** Every file of the vault with its bytes, to check that nothing changed. */
async function snapshot(): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  const walk = async (folder: string, prefix: string) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(join(folder, entry.name), `${prefix}${entry.name}/`)
      else files[prefix + entry.name] = await readFile(join(folder, entry.name), 'utf8')
    }
  }
  await walk(vault(), '')
  return files
}

/** The idea note once moved to Script in `format`, linking `script` (vault-relative, no `.md`). */
const ideaAfter = (format: string, script: string) =>
  SEED_NOTE.replace('formato: Da decidere', `formato: ${format}`)
    .replace('stato: Bozza', 'stato: Copione')
    .replace('updated: 2026-11-02', `updated: 2030-01-02\ncopione: "[[${script}]]"`)

describe('moving an idea to Script', () => {
  beforeEach(() => start(PATHS()))

  it('asks the format: a change without it, or with another format, is refused and changes nothing', async () => {
    const before = await snapshot()

    const missing = await toScript()
    expect(missing).toEqual({ status: 400, body: { code: 'invalid', error: 'Moving to Script asks: Format' } })
    const other = await toScript('Video')
    expect(other).toEqual({ status: 400, body: { code: 'invalid', error: 'The format is Reel or Carosello, not "Video"' } })

    expect(await snapshot()).toEqual(before)
  })

  it('as a Reel: writes formato and stato on the idea, which stays where it is, and creates its script from the reel template in the reel scripts folder', async () => {
    const { status, body } = await toScript('Reel')

    expect(status).toBe(200)
    expect(body).toMatchObject({ path: SEED, title: 'Seed round', section: 'Modelli', stage: 'Copione' })
    expect(await readdir(ideas('Modelli'))).toEqual(['Bozza - Seed round.md'])
    expect(await onDisk(ideas(SEED))).toBe(ideaAfter('Reel', 'Spati/Reel/Copioni/Reel - Copione - Seed round'))
    expect(body.version).toBe(await version(SEED))

    expect(await readdir(vault('Spati/Reel/Copioni'))).toEqual(['Reel - Copione - Seed round.md'])
    expect(await onDisk(vault('Spati/Reel/Copioni/Reel - Copione - Seed round.md'))).toBe(
      [
        '---',
        'tipo: copione',
        'idea: "[[Spati/Idee/Modelli/Bozza - Seed round]]"',
        'formato: Reel',
        'stato: Copione',
        'fonte: "https://example.org/seed"',
        'created: 2030-01-02',
        'updated: 2030-01-02',
        '---',
        '',
        '# Seed round',
        '',
        '- Canale: Spati | Spati Chill',
        '- Tema:',
        '- Format: Spiegato in 60 secondi',
        '- Uscita prevista:',
        '',
        '## Gancio (primi 3 secondi)',
        '',
        '## Cosa è successo',
        '',
        '## Perché conta',
        '',
        '## Cosa aspettarsi',
        '',
        '## Fonti',
        '',
        '- https://example.org/seed',
        '',
      ].join('\n'),
    )
    expect(await readdir(vault('Spati/Caroselli/Copioni'))).toEqual([])
    expect(await onDisk(vault('Templates/Spati - Video breve.md'))).toBe(REEL_TEMPLATE)
  })

  it('as a Carosello: creates its script from the carousel template in the carousel scripts folder', async () => {
    const { status } = await toScript('Carosello')

    expect(status).toBe(200)
    expect(await onDisk(ideas(SEED))).toBe(ideaAfter('Carosello', 'Spati/Caroselli/Copioni/Carosello - Copione - Seed round'))
    expect(await readdir(vault('Spati/Reel/Copioni'))).toEqual([])
    expect(await onDisk(vault('Spati/Caroselli/Copioni/Carosello - Copione - Seed round.md'))).toBe(
      [
        '---',
        'tipo: copione',
        'idea: "[[Spati/Idee/Modelli/Bozza - Seed round]]"',
        'formato: Carosello',
        'stato: Copione',
        'fonte: "https://example.org/seed"',
        'created: 2030-01-02',
        'updated: 2030-01-02',
        '---',
        '',
        '# Seed round',
        '',
        '- Canale: Spati | Spati Chill',
        '- Rubrica:',
        '- Uscita prevista:',
        '',
        '## Slide',
        '',
        '1. Copertina:',
        '2.',
        '3.',
        '7. Chiusura e invito a seguire',
        '',
        '## Fonti',
        '',
        '- https://example.org/seed',
        '',
      ].join('\n'),
    )
  })

  it('keeps the template as it is where the idea has nothing to fill: no source, the Fonti line stays empty', async () => {
    const plain = 'Scienza/Idea - Neutrini.md'
    await mkdir(ideas('Scienza'))
    await writeFile(ideas(plain), ['---', 'tipo: idea', 'stato: Idea', '---', '# Neutrini', ''].join('\n'))

    // An Idea - X note moving on to Script is renamed Bozza - X, and the script links it there.
    expect(await toScript('Reel', plain)).toMatchObject({ status: 200, body: { path: 'Scienza/Bozza - Neutrini.md' } })

    expect(await onDisk(vault('Spati/Reel/Copioni/Reel - Copione - Neutrini.md'))).toBe(
      ['---', 'tipo: copione', 'idea: "[[Spati/Idee/Scienza/Bozza - Neutrini]]"', 'formato: Reel', 'stato: Copione', 'created: 2030-01-02', 'updated: 2030-01-02', '---', ''].join('\n') +
        REEL_TEMPLATE.split('---\n').slice(2).join('---\n').replace('{{title}}', 'Neutrini'),
    )
  })

  it('creates no other script for an idea that already links one: back from To shoot, its script note goes back to the Copione name (#63)', async () => {
    const linked = SEED_NOTE.replace('stato: Bozza', 'stato: Da girare\ncopione: "[[Spati/Reel/Copioni/Reel - Copione da girare - Seed round]]"')
    await writeFile(ideas(SEED), linked)
    await writeFile(vault('Spati/Reel/Copioni/Reel - Copione da girare - Seed round.md'), '---\ntipo: copione\nformato: Reel\nstato: Da girare\n---\n')

    expect((await toScript()).status).toBe(200)

    expect(await onDisk(ideas(SEED))).toBe(
      linked
        .replace('stato: Da girare', 'stato: Copione')
        .replace('Reel - Copione da girare - Seed round', 'Reel - Copione - Seed round')
        .replace('updated: 2026-11-02', 'updated: 2030-01-02'),
    )
    expect(await readdir(vault('Spati/Reel/Copioni'))).toEqual(['Reel - Copione - Seed round.md'])
  })

  it('refuses the change and changes nothing when a script note of that name is already in the folder', async () => {
    await writeFile(vault('Spati/Reel/Copioni/Reel - Copione - Seed round.md'), 'Un altro copione.\n')
    const before = await snapshot()

    expect(await toScript('Reel')).toEqual({
      status: 409,
      body: { code: 'name-collision', error: 'A note named "Reel - Copione - Seed round" is already in Spati/Reel/Copioni: nothing was changed.' },
    })
    expect(await snapshot()).toEqual(before)
  })
})

describe('moving an idea to Script without what it needs', () => {
  it('refuses and changes nothing when the format has no template set, saying what is missing', async () => {
    await start({ ...PATHS(), reelTemplate: undefined })
    const before = await snapshot()

    expect(await toScript('Reel')).toEqual({
      status: 400,
      body: { code: 'missing-template', error: "No Reel template: set it in this profile's Settings. Nothing was changed." },
    })
    expect(await snapshot()).toEqual(before)
  })

  it('refuses and changes nothing when the template file is not there', async () => {
    await start(PATHS())
    await rm(vault('Templates/Spati - Carosello.md'))
    const before = await snapshot()

    expect(await toScript('Carosello')).toEqual({
      status: 400,
      body: { code: 'missing-template', error: `The Carousel template ${vault('Templates/Spati - Carosello.md')} is not there. Nothing was changed.` },
    })
    expect(await snapshot()).toEqual(before)
  })

  it('refuses and changes nothing when the scripts folder is not set or not there', async () => {
    await start({ ...PATHS(), carouselScripts: undefined })
    const before = await snapshot()
    expect(await toScript('Carosello')).toEqual({
      status: 400,
      body: { code: 'missing-folder', error: "No Carousel scripts folder: set it in this profile's Settings. Nothing was changed." },
    })

    await rm(vault('Spati/Reel/Copioni'), { recursive: true })
    const without = await snapshot()
    expect(await toScript('Reel')).toEqual({
      status: 400,
      body: { code: 'missing-folder', error: `The Reel scripts folder ${vault('Spati/Reel/Copioni')} is not there. Nothing was changed.` },
    })
    expect(await snapshot()).toEqual(without)
  })

  it('refuses and changes nothing when the scripts folder is outside the vault, where the idea could not link it', async () => {
    const outside = join(scratch, 'Elsewhere')
    await mkdir(outside)
    await start({ ...PATHS(), reelScripts: outside })
    const before = await snapshot()

    expect(await toScript('Reel')).toEqual({
      status: 400,
      body: { code: 'missing-folder', error: `The Reel scripts folder ${outside} is not inside the vault. Nothing was changed.` },
    })
    expect(await snapshot()).toEqual(before)
    expect(await readdir(outside)).toEqual([])
  })
})
