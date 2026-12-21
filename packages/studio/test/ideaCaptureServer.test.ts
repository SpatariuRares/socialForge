import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'

let scratch: string
let server: Server
let url: string

const EXISTING = ['---', 'tipo: idea', 'stato: Bozza', 'umore: curioso', '---', '# Seed round', '', 'Written in Obsidian.', ''].join('\n')

const ideasFolder = (path = '') => join(scratch, 'Vault', 'Idee', path)
const onDisk = (path: string) => readFile(ideasFolder(path), 'utf8')

async function note(path: string, markdown: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, markdown)
}

async function listen(ideaLake: { ideas?: string } = { ideas: ideasFolder() }) {
  server = createStudioServer({ staticDir: join(scratch, 'public'), ideaLake, today: () => '2030-01-02' })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

const capture = async (body: unknown) => {
  const response = await fetch(`${url}/api/ideas`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-capture-')))
  await note(ideasFolder('Modelli/Bozza - Seed round.md'), EXISTING)
  await note(ideasFolder('Sicurezza/Idea - Phishing kits.md'), ['---', 'tipo: idea', 'stato: Idea', '---', '# Phishing kits', ''].join('\n'))
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('POST /api/ideas', () => {
  it("creates \"Idea - <title>.md\" in the section's folder with the vault's frontmatter and today's dates", async () => {
    await listen()

    const { status, body } = await capture({ title: 'Open weights', section: 'Modelli', format: 'Carosello', source: 'https://example.com/a: b', hook: 'Chi vince?' })

    expect(status).toBe(201)
    expect(body).toMatchObject({ path: 'Modelli/Idea - Open weights.md', title: 'Open weights', section: 'Modelli', stage: 'Idea', format: 'Carosello', hook: 'Chi vince?' })
    expect(await onDisk('Modelli/Idea - Open weights.md')).toBe(
      [
        '---',
        'tipo: idea',
        'stato: Idea',
        'formato: Da decidere',
        'formato_proposto: Carosello',
        'fonte: "https://example.com/a: b"',
        'gancio: Chi vince?',
        'created: 2030-01-02',
        'updated: 2030-01-02',
        '---',
        '# Open weights',
        '',
      ].join('\n'),
    )
  })

  it('leaves out the fields not given, and the new idea is on the board in the Idea column', async () => {
    await listen()

    expect((await capture({ title: '  Agenti  ', section: 'Sicurezza' })).status).toBe(201)

    expect(await onDisk('Sicurezza/Idea - Agenti.md')).toBe(
      ['---', 'tipo: idea', 'stato: Idea', 'formato: Da decidere', 'created: 2030-01-02', 'updated: 2030-01-02', '---', '# Agenti', ''].join('\n'),
    )
    const lake = await (await fetch(`${url}/api/ideas`)).json()
    expect(lake.ideas).toContainEqual({ path: 'Sicurezza/Idea - Agenti.md', title: 'Agenti', section: 'Sicurezza', stage: 'Idea', version: expect.stringMatching(/^[0-9a-f]{64}$/) })
  })

  it('refuses a title whose note already exists, at any stage, and overwrites nothing', async () => {
    await listen()

    const exists = await capture({ title: 'Seed round', section: 'Modelli' })
    expect(exists).toEqual({ status: 409, body: { code: 'name-collision', error: 'An idea named "Seed round" already exists in Modelli: nothing was written.' } })
    await note(ideasFolder('Sicurezza/Idea - Agenti.md'), 'my own note')
    expect((await capture({ title: 'Agenti', section: 'Sicurezza' })).body.code).toBe('name-collision')

    expect(await onDisk('Modelli/Bozza - Seed round.md')).toBe(EXISTING)
    expect(await onDisk('Sicurezza/Idea - Agenti.md')).toBe('my own note')
    expect(await readdir(ideasFolder('Modelli'))).toEqual(['Bozza - Seed round.md'])
  })

  it('refuses an unknown section and writes nothing', async () => {
    await listen()

    expect(await capture({ title: 'Lost', section: 'Nowhere' })).toEqual({ status: 400, body: { code: 'unknown-section', error: 'Unknown section "Nowhere": choose one of Modelli, Sicurezza.' } })
    expect((await capture({ title: 'Lost', section: '../Modelli' })).body.code).toBe('unknown-section')
    expect(await readdir(ideasFolder())).toEqual(['Modelli', 'Sicurezza'])
  })

  it('refuses a title that is empty or cannot be a note name', async () => {
    await listen()

    for (const title of ['', '   ', 'a/b', '.hidden', 'What? [[link]]']) {
      expect((await capture({ title, section: 'Modelli' })).body.code).toBe('invalid')
    }
    expect((await capture({ section: 'Modelli' })).status).toBe(400)
    expect(await readdir(ideasFolder('Modelli'))).toEqual(['Bozza - Seed round.md'])
  })

  it('says what to set when the profile has no ideas folder', async () => {
    await listen({})

    expect(await capture({ title: 'Agenti', section: 'Modelli' })).toMatchObject({ status: 404, body: { code: 'not-configured' } })
  })
})
