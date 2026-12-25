import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import type { IdeaLakePaths } from '../shared/setup'

let scratch: string
let server: Server
let url: string

const SEED = 'Modelli/Idea - Seed round.md'
const SEED_NOTE = ['---', 'tipo: idea', 'stato: Idea', 'formato_proposto: Carosello', 'updated: 2026-11-02', '---', '# Seed round', '', 'Research.', ''].join('\n')
const OTHER = 'Scienza/Idea - Neutrini.md'
const OTHER_NOTE = ['---', 'tipo: idea', 'stato: Idea', '---', '# Neutrini', ''].join('\n')

/** Notes elsewhere in the vault that link to the seed idea in every form Obsidian writes, and to other notes. */
const INDEX = 'Spati/Idee.md'
const INDEX_NOTE = [
  '# Idee',
  '',
  '| Idea | Stato |',
  '| --- | --- |',
  '| [[Spati/Idee/Modelli/Idea - Seed round\\|Seed round]] | Idea |',
  '| [[Spati/Idee/Scienza/Idea - Neutrini\\|Neutrini]] | Idea |',
  '',
  'Vedi [[Spati/Idee/Modelli/Idea - Seed round]] e [[Spati/Idee/Modelli/Idea - Seed round.md|il seed]].',
  'Sezione: [[Spati/Idee/Modelli/Idea - Seed round#Fonti|le fonti]], embed ![[Spati/Idee/Modelli/Idea - Seed round]].',
  'Breve: [[Idea - Seed round]] e [[Idea - Seed round|alias]] e [[Idea - Seed round#Fonti]].',
  'Simile ma diverso: [[Spati/Idee/Modelli/Idea - Seed round bis]] [[Idea - Seed]] [[#Fonti]].',
  '',
  '```',
  '[[Spati/Idee/Modelli/Idea - Seed round]]',
  '```',
  'In linea `[[Idea - Seed round]]` resta.',
  '',
].join('\r\n')
const SELECTION = 'Spati/Redazione/Selezioni/2026-12-19 - Selezione.md'
const SELECTION_NOTE = ['---', 'idea: "[[Spati/Idee/Modelli/Idea - Seed round|Seed round]]"', '---', '1. [[Spati/Idee/Modelli/Idea - Seed round|La bozza precedente]] 🙂', ''].join('\n')
const UNRELATED = 'Spati/Redazione/Altro.md'
const UNRELATED_NOTE = 'Nessun link qui, solo [[Spati/Redazione/Identità visiva#Plastilina|plastilina]].\n'

const vault = (path = '') => join(scratch, 'Vault', ...path.split('/').filter(Boolean))
const ideas = (path = '') => vault(`Spati/Idee/${path}`)
const onDisk = (file: string) => readFile(file, 'utf8')

async function start(paths: IdeaLakePaths) {
  server = createStudioServer({ staticDir: join(scratch, 'public'), ideaLake: paths, today: () => '2030-01-02' })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-rename-')))
  await mkdir(ideas('Modelli'), { recursive: true })
  await mkdir(ideas('Scienza'), { recursive: true })
  await mkdir(vault('Spati/Redazione/Selezioni'), { recursive: true })
  await writeFile(ideas(SEED), SEED_NOTE)
  await writeFile(ideas(OTHER), OTHER_NOTE)
  await writeFile(vault(INDEX), INDEX_NOTE)
  await writeFile(vault(SELECTION), SELECTION_NOTE)
  await writeFile(vault(UNRELATED), UNRELATED_NOTE)
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await chmod(vault('Spati/Redazione/Selezioni'), 0o755).catch(() => undefined)
  await chmod(vault(SELECTION), 0o644).catch(() => undefined)
  await rm(scratch, { recursive: true, force: true })
})

const version = async (path: string) => (await (await fetch(`${url}/api/ideas/note?path=${encodeURIComponent(path)}`)).json()).version as string

const send = async (method: string, route: string, body: unknown) => {
  const response = await fetch(`${url}${route}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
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

const BOZZA = 'Modelli/Bozza - Seed round.md'
const bozzaNote = SEED_NOTE.replace('stato: Idea', 'stato: Bozza').replace('updated: 2026-11-02', 'updated: 2030-01-02')

/** The index as it reads once the seed idea is `Modelli/Bozza - Seed round`. */
const indexAfter = (full: string, short: string) =>
  INDEX_NOTE.split('Spati/Idee/Modelli/Idea - Seed round bis')
    .map((part) => part.replace(/(?<!`)\[\[Spati\/Idee\/Modelli\/Idea - Seed round(?=[\]|#.\\])/g, `[[${full}`).replace(/(?<!`)\[\[Idea - Seed round(?=[\]|#])/g, `[[${short}`))
    .join('Spati/Idee/Modelli/Idea - Seed round bis')
    // Code is not a link: a fenced block and inline code are kept as written.
    .replace(`\`\`\`\r\n[[${full}]]\r\n\`\`\``, '```\r\n[[Spati/Idee/Modelli/Idea - Seed round]]\r\n```')

describe('Idea → Outline renames the note, with every link to it', () => {
  beforeEach(() => start({ vault: vault(), ideas: ideas() }))

  it('renames Idea - X to Bozza - X in the same section, keeping its content, and rewrites every link in the vault', async () => {
    const { status, body } = await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'Bozza' })

    expect(status).toBe(200)
    expect(body).toMatchObject({ path: BOZZA, title: 'Seed round', section: 'Modelli', stage: 'Bozza' })
    expect((await readdir(ideas('Modelli'))).sort()).toEqual(['Bozza - Seed round.md'])
    expect(await onDisk(ideas(BOZZA))).toBe(bozzaNote)

    expect(await onDisk(vault(INDEX))).toBe(indexAfter('Spati/Idee/Modelli/Bozza - Seed round', 'Bozza - Seed round'))
    expect(await onDisk(vault(SELECTION))).toBe(SELECTION_NOTE.replaceAll('Modelli/Idea - Seed round', 'Modelli/Bozza - Seed round'))
    expect(await onDisk(vault(UNRELATED))).toBe(UNRELATED_NOTE)
    expect(await onDisk(ideas(OTHER))).toBe(OTHER_NOTE)
    // The renamed note is read back at its new path.
    expect((await (await fetch(`${url}/api/ideas/note?path=${encodeURIComponent(BOZZA)}`)).json()).version).toBe(body.version)
  })

  it('writes a short link as the full path when the new name is not unique in the vault', async () => {
    await mkdir(vault('Archivio'), { recursive: true })
    await writeFile(vault('Archivio/Bozza - Seed round.md'), 'Un omonimo.\n')

    expect((await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'Bozza' })).status).toBe(200)

    expect(await onDisk(vault(INDEX))).toBe(indexAfter('Spati/Idee/Modelli/Bozza - Seed round', 'Spati/Idee/Modelli/Bozza - Seed round'))
    expect(await onDisk(vault('Archivio/Bozza - Seed round.md'))).toBe('Un omonimo.\n')
  })

  it('leaves a short link alone when the old name was not unique: it never pointed at this note for sure', async () => {
    await mkdir(vault('Archivio'), { recursive: true })
    await writeFile(vault('Archivio/Idea - Seed round.md'), 'Un omonimo.\n')

    expect((await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'Bozza' })).status).toBe(200)

    expect(await onDisk(vault(INDEX))).toBe(indexAfter('Spati/Idee/Modelli/Bozza - Seed round', 'Idea - Seed round'))
  })

  it('refuses a rename onto an existing note and changes nothing on disk', async () => {
    await writeFile(ideas(BOZZA), 'Already here.\n')
    const before = await snapshot()

    expect(await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'Bozza' })).toEqual({
      status: 409,
      body: { code: 'name-collision', error: 'A note named "Bozza - Seed round" is already in Modelli: nothing was changed.' },
    })
    expect(await snapshot()).toEqual(before)
  })

  it('refuses when a note to rewrite is read-only, and changes nothing on disk', async () => {
    const before = await snapshot()
    await chmod(vault(SELECTION), 0o444)

    const { status, body } = await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'Bozza' })

    expect(status).toBe(500)
    expect(body).toEqual({ code: 'not-writable', error: `Studio cannot write ${SELECTION}: nothing was changed.` })
    expect(await snapshot()).toEqual(before)
  })

  // Windows ignores the read-only attribute of a folder: files can still be written in it.
  it.skipIf(process.platform === 'win32')('refuses when a note to rewrite is in a folder Studio cannot write, and changes nothing on disk', async () => {
    const before = await snapshot()
    await chmod(vault('Spati/Redazione/Selezioni'), 0o555)

    const { status, body } = await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'Bozza' })

    expect(status).toBe(500)
    expect(body).toEqual({ code: 'not-writable', error: `Studio cannot write ${SELECTION}: nothing was changed.` })
    await chmod(vault('Spati/Redazione/Selezioni'), 0o755)
    expect(await snapshot()).toEqual(before)
  })

  it('refuses a rename of a note changed since it was read, and changes nothing', async () => {
    const read = await version(SEED)
    await writeFile(ideas(SEED), SEED_NOTE + 'Edited in Obsidian.\n')
    const before = await snapshot()

    expect((await send('POST', '/api/ideas/stage', { path: SEED, version: read, stage: 'Bozza' })).body.code).toBe('changed-outside-studio')
    expect(await snapshot()).toEqual(before)
  })

  it('renames Idea - X to Bozza - X for every later stage of the flow too, with its links', async () => {
    const { status, body } = await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'Programmato' })

    expect(status).toBe(200)
    expect(body).toMatchObject({ path: BOZZA, stage: 'Programmato' })
    expect((await readdir(ideas('Modelli'))).sort()).toEqual(['Bozza - Seed round.md'])
    expect(await onDisk(vault(SELECTION))).toBe(SELECTION_NOTE.replaceAll('Modelli/Idea - Seed round', 'Modelli/Bozza - Seed round'))
  })

  it('renames Bozza - X back to Idea - X when the idea goes back to Idea, with its links', async () => {
    const outline = await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'Bozza' })

    const { status, body } = await send('POST', '/api/ideas/stage', { path: BOZZA, version: outline.body.version, stage: 'Idea' })

    expect(status).toBe(200)
    expect(body).toMatchObject({ path: SEED, stage: 'Idea' })
    expect((await readdir(ideas('Modelli'))).sort()).toEqual(['Idea - Seed round.md'])
    expect(await onDisk(vault(SELECTION))).toBe(SELECTION_NOTE)
  })

  it('keeps the name On hold and Discarded', async () => {
    const held = await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'In attesa di novità', answers: { resumeIf: 'esce GPT-6' } })
    expect(held.body.path).toBe(SEED)
    const discarded = await send('POST', '/api/ideas/stage', { path: SEED, version: held.body.version, stage: 'Scartata', answers: { reason: 'già fatto' } })
    expect(discarded.body.path).toBe(SEED)
    expect(await onDisk(vault(INDEX))).toBe(INDEX_NOTE)
  })
})

describe('A section change moves the note to the section folder', () => {
  beforeEach(() => start({ vault: vault(), ideas: ideas() }))

  it('moves the note with its fields saved and rewrites every link to it', async () => {
    const { status, body } = await send('PUT', '/api/ideas/note', { path: SEED, version: await version(SEED), fields: { section: 'Scienza', hook: 'Chi paga?' } })

    expect(status).toBe(200)
    expect(body).toMatchObject({ path: 'Scienza/Idea - Seed round.md', section: 'Scienza', hook: 'Chi paga?' })
    expect(await readdir(ideas('Modelli'))).toEqual([])
    expect(await onDisk(ideas('Scienza/Idea - Seed round.md'))).toBe(SEED_NOTE.replace('updated: 2026-11-02', 'updated: 2030-01-02\ngancio: Chi paga?'))
    // The short name is still unique, so a short link stays as written.
    expect(await onDisk(vault(INDEX))).toBe(indexAfter('Spati/Idee/Scienza/Idea - Seed round', 'Idea - Seed round'))
    expect(await onDisk(vault(SELECTION))).toBe(SELECTION_NOTE.replaceAll('Modelli/Idea - Seed round', 'Scienza/Idea - Seed round'))
  })

  it('refuses a section the board does not have, and a move onto an idea of the same name', async () => {
    const before = await snapshot()
    expect(await send('PUT', '/api/ideas/note', { path: SEED, version: await version(SEED), fields: { section: 'Nowhere' } })).toEqual({
      status: 400,
      body: { code: 'unknown-section', error: 'Unknown section "Nowhere": choose one of Modelli, Scienza.' },
    })
    await writeFile(ideas('Scienza/Bozza - Seed round.md'), ['---', 'tipo: idea', 'stato: Bozza', '---', ''].join('\n'))
    const withTwin = await snapshot()
    expect(await send('PUT', '/api/ideas/note', { path: SEED, version: await version(SEED), fields: { section: 'Scienza' } })).toEqual({
      status: 409,
      body: { code: 'name-collision', error: 'An idea named "Seed round" is already in Scienza: nothing was changed.' },
    })
    expect(await snapshot()).toEqual(withTwin)
    expect(withTwin).toMatchObject(before)
  })

  it('keeps the note in place when the section sent is its own', async () => {
    expect((await send('PUT', '/api/ideas/note', { path: SEED, version: await version(SEED), fields: { section: 'Modelli' } })).body.path).toBe(SEED)
    expect(await onDisk(vault(INDEX))).toBe(INDEX_NOTE)
  })
})

const NO_VAULT = {
  code: 'no-vault',
  error: "Renaming or moving a note needs the vault, to rewrite the links to it: set Vault, the vault folder that holds the ideas folder, in this profile's Settings. Nothing was changed.",
}

describe('Without a vault root holding the ideas folder', () => {
  it('refuses a stage change that renames the note, and changes nothing', async () => {
    await start({ ideas: ideas() })
    const before = await snapshot()

    expect(await send('POST', '/api/ideas/stage', { path: SEED, version: await version(SEED), stage: 'Bozza' })).toEqual({ status: 400, body: NO_VAULT })

    expect(await snapshot()).toEqual(before)
  })

  it('refuses a section move, and changes nothing', async () => {
    await start({ vault: vault('Spati/Redazione'), ideas: ideas() })
    const before = await snapshot()

    expect(await send('PUT', '/api/ideas/note', { path: SEED, version: await version(SEED), fields: { section: 'Scienza' } })).toEqual({ status: 400, body: NO_VAULT })

    expect(await snapshot()).toEqual(before)
  })

  it('still saves a change of the fields alone', async () => {
    await start({ ideas: ideas() })

    const saved = await send('PUT', '/api/ideas/note', { path: SEED, version: await version(SEED), fields: { format: 'Reel' } })

    expect(saved.status).toBe(200)
    expect(saved.body.path).toBe(SEED)
    expect(await onDisk(ideas(SEED))).toContain('formato_proposto: Reel')
  })
})
