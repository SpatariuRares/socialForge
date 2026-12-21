import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { todayIn } from '../shared/timeZone'

let scratch: string
let server: Server
let url: string

const SEED = 'Modelli/Idea - Seed round.md'
const SEED_NOTE = [
  '---',
  'tipo: idea',
  'stato: Idea',
  'creato: 2026-11-02',
  'formato: Da decidere',
  'formato_proposto: Carosello',
  'priorita: subito',
  'tags:',
  '  - funding',
  '  - "startup"',
  'fonte: https://example.com/seed',
  'umore: "curioso" # a field Studio does not know',
  'updated: 2026-11-02',
  '---',
  '# Seed round',
  '',
  '**Chi paga il seed?**',
  '',
  'Notes with a [[Wikilink]] and trailing spaces.  ',
  '',
].join('\n')

const vault = (path = '') => join(scratch, 'Vault', path)
const ideasFolder = (path = '') => join(scratch, 'Vault', 'Idee', path)
const onDisk = (path: string) => readFile(ideasFolder(path), 'utf8')

async function note(path: string, markdown: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, markdown)
}

async function listen(ideaLake: { ideas?: string; vault?: string } = { ideas: ideasFolder(), vault: vault() }) {
  server = createStudioServer({ staticDir: join(scratch, 'public'), ideaLake })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

const read = async (path: string) => {
  const response = await fetch(`${url}/api/ideas/note?path=${encodeURIComponent(path)}`)
  return { status: response.status, body: await response.json() }
}

const save = async (body: unknown) => {
  const response = await fetch(`${url}/api/ideas/note`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-details-')))
  await note(ideasFolder(SEED), SEED_NOTE)
  await note(ideasFolder('Sicurezza/Bozza - Phishing kits.md'), ['---', 'tipo: idea', 'stato: Bozza', 'gancio: "Quanto costa: poco"', '---', '# Phishing kits', ''].join('\n'))
  await note(ideasFolder('Indice.md'), ['---', 'tipo: indice', '---', '# Indice'].join('\n'))
  await note(vault('Altro.md'), ['---', 'tipo: idea', 'stato: Idea', '---', '# Outside the ideas folder'].join('\n'))
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('GET /api/ideas/note', () => {
  it("reads an idea's fields, its Markdown body, its version and its Obsidian link", async () => {
    await listen()

    const { status, body } = await read(SEED)

    expect(status).toBe(200)
    expect(body).toEqual({
      path: SEED,
      title: 'Seed round',
      section: 'Modelli',
      stage: 'Idea',
      format: 'Carosello',
      source: 'https://example.com/seed',
      priority: 'subito',
      // No gancio: the hook is the bold lead line, as on the card.
      hook: 'Chi paga il seed?',
      body: '# Seed round\n\n**Chi paga il seed?**\n\nNotes with a [[Wikilink]] and trailing spaces.  \n',
      version: expect.stringMatching(/^[0-9a-f]{64}$/),
      obsidian: 'obsidian://open?vault=Vault&file=Idee%2FModelli%2FIdea%20-%20Seed%20round',
    })
  })

  it('gives no Obsidian link without a vault root holding the ideas folder', async () => {
    await listen({ ideas: ideasFolder() })

    expect((await read(SEED)).body.obsidian).toBeUndefined()
  })

  it('says what to set when the profile has no ideas folder', async () => {
    await listen({})

    expect((await read(SEED)).body).toMatchObject({ code: 'not-configured' })
    expect((await save({ path: SEED, version: 'x' })).status).toBe(404)
  })

  it('finds no idea outside the ideas folder, nor a note that is not an idea', async () => {
    await listen()

    expect(await read('../Altro.md')).toEqual({ status: 404, body: { code: 'not-found', error: 'No idea note at ../Altro.md' } })
    expect((await read('Indice.md')).status).toBe(404)
    expect((await read('Modelli/Missing.md')).status).toBe(404)
  })
})

describe('PUT /api/ideas/note', () => {
  it('writes the fields to the note, keeping unknown fields, their order and the body as written, and a hook from the bold lead in that line', async () => {
    await listen()
    const { body: idea } = await read(SEED)

    const { status, body } = await save({ path: SEED, version: idea.version, fields: { format: 'Reel', hook: 'Chi paga: davvero?' } })

    expect(status).toBe(200)
    expect(await onDisk(SEED)).toBe(
      [
        '---',
        'tipo: idea',
        'stato: Idea',
        'creato: 2026-11-02',
        'formato: Da decidere',
        'formato_proposto: Reel',
        'priorità: subito',
        'tags:',
        '  - funding',
        '  - "startup"',
        'fonte: https://example.com/seed',
        'umore: "curioso" # a field Studio does not know',
        `updated: ${todayIn(undefined)}`,
        '---',
        '# Seed round',
        '',
        '**Chi paga: davvero?**',
        '',
        'Notes with a [[Wikilink]] and trailing spaces.  ',
        '',
      ].join('\n'),
    )
    expect(body).toMatchObject({ path: SEED, format: 'Reel', hook: 'Chi paga: davvero?', priority: 'subito' })
    expect(body.version).not.toBe(idea.version)
    expect((await read(SEED)).body.version).toBe(body.version)
  })

  it('writes a new body, removes a cleared field and the priority, and writes priorità and updated when they are missing', async () => {
    await listen()
    const path = 'Sicurezza/Bozza - Phishing kits.md'
    const { body: idea } = await read(path)

    const { status } = await save({ path, version: idea.version, fields: { hook: '', priority: 'subito', source: '#tag source' }, body: '# Phishing kits\n\nNew research.\n' })

    expect(status).toBe(200)
    expect(await onDisk(path)).toBe(
      ['---', 'tipo: idea', 'stato: Bozza', 'fonte: "#tag source"', 'priorità: subito', `updated: ${todayIn(undefined)}`, '---', '# Phishing kits', '', 'New research.', ''].join('\n'),
    )
    const cleared = await save({ path, version: (await read(path)).body.version, fields: { priority: '' } })
    expect(cleared.status).toBe(200)
    expect(await onDisk(path)).not.toContain('priorit')
  })

  it('reads and edits a hook written as the vault does, **Gancio** — «…»', async () => {
    await listen()
    const path = 'Modelli/Idea - Open weight.md'
    await note(ideasFolder(path), ['---', 'tipo: idea', 'stato: Idea', '---', '# Open weight', '', '**Gancio** — «Perché regalano i pesi?»', '', 'Body.', ''].join('\n'))
    const { body: idea } = await read(path)
    expect(idea.hook).toBe('Perché regalano i pesi?')
    const board = await (await fetch(`${url}/api/ideas`)).json()
    expect(board.ideas.find((card: { path: string }) => card.path === path).hook).toBe('Perché regalano i pesi?')

    expect((await save({ path, version: idea.version, fields: { hook: 'Chi li paga?' } })).status).toBe(200)

    const written = await onDisk(path)
    expect(written).toContain('\n**Gancio** — «Chi li paga?»\n\nBody.\n')
    expect(written).not.toContain('gancio:')
  })

  it('keeps the CRLF line endings of a note when its hook or body is edited', async () => {
    await listen()
    const path = 'Modelli/Idea - Fresh.md'
    await note(ideasFolder(path), '---\r\ntipo: idea\r\nstato: Idea\r\nformato: Da decidere\r\n---\r\n# Fresh\r\n\r\n**Lead bold**\r\n\r\nBody line.\r\n')
    const { body: idea } = await read(path)

    expect((await save({ path, version: idea.version, fields: { hook: 'Nuovo' } })).status).toBe(200)
    expect(await onDisk(path)).toMatch(/---\r\n# Fresh\r\n\r\n\*\*Nuovo\*\*\r\n\r\nBody line\.\r\n$/)

    expect((await save({ path, version: (await read(path)).body.version, body: '# Fresh\n\nNew body.\n' })).status).toBe(200)
    expect(await onDisk(path)).toMatch(/---\r\n# Fresh\r\n\r\nNew body\.\r\n$/)
    expect((await onDisk(path)).replace(/\r\n/g, '')).not.toContain('\n')
  })

  it('keeps a hook from gancio in gancio, leaving a bold lead line of the body as it is', async () => {
    await listen()
    const path = 'Sicurezza/Idea - Agents.md'
    const markdown = ['---', 'tipo: idea', 'stato: Idea', 'gancio: Chi controlla gli agenti?', '---', '# Agents', '', '**Una riga in grassetto**', ''].join('\n')
    await note(ideasFolder(path), markdown)
    const { body: idea } = await read(path)
    expect(idea.hook).toBe('Chi controlla gli agenti?')

    expect((await save({ path, version: idea.version, fields: { hook: 'Chi li ferma?' } })).status).toBe(200)

    expect(await onDisk(path)).toBe(['---', 'tipo: idea', 'stato: Idea', 'gancio: Chi li ferma?', `updated: ${todayIn(undefined)}`, '---', '# Agents', '', '**Una riga in grassetto**', ''].join('\n'))
  })

  it("sets updated to the profile's today", async () => {
    server = createStudioServer({ staticDir: join(scratch, 'public'), ideaLake: { ideas: ideasFolder() }, today: () => '2030-01-02' })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const { body: idea } = await read(SEED)

    expect((await save({ path: SEED, version: idea.version, fields: { hook: 'Chi paga?' } })).status).toBe(200)
    expect(await onDisk(SEED)).toContain('\nupdated: 2030-01-02\n')
  })

  it('refuses a save over a note changed outside Studio, and leaves the note as it is', async () => {
    await listen()
    const { body: idea } = await read(SEED)
    const edited = SEED_NOTE.replace('Notes with', 'Edited in Obsidian, notes with')
    await writeFile(ideasFolder(SEED), edited)

    const { status, body } = await save({ path: SEED, version: idea.version, fields: { format: 'Reel' } })

    expect(status).toBe(409)
    expect(body).toEqual({ code: 'changed-outside-studio', error: 'The note changed outside Studio since it was read: reload it before saving.' })
    expect(await onDisk(SEED)).toBe(edited)
  })

  it('never writes outside the ideas folder, nor a note that is not an idea', async () => {
    await listen()
    const outside = await readFile(vault('Altro.md'), 'utf8')

    expect((await save({ path: '../Altro.md', version: 'x', fields: { format: 'Reel' } })).status).toBe(404)
    expect((await save({ path: 'Indice.md', version: 'x', fields: { format: 'Reel' } })).status).toBe(404)
    await symlink(vault('Altro.md'), ideasFolder('Modelli/Idea - Linked out.md'))
    const linked = await read('Modelli/Idea - Linked out.md')
    expect(linked.status).toBe(404)
    expect((await save({ path: 'Modelli/Idea - Linked out.md', version: 'x', fields: { format: 'Reel' } })).status).toBe(404)
    expect(await readFile(vault('Altro.md'), 'utf8')).toBe(outside)
  })

  it('refuses a request without a path and version, or with a field that is not text', async () => {
    await listen()

    expect((await save({ path: SEED, fields: {} })).status).toBe(400)
    expect((await save({ path: SEED, version: 'x', fields: { format: 3 } })).status).toBe(400)
    expect((await save({ path: SEED, version: 'x', fields: { priority: 'dopo' } })).status).toBe(400)
    expect(await onDisk(SEED)).toBe(SEED_NOTE)
  })
})
