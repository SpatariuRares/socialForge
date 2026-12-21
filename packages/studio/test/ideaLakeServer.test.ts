import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer, type StudioProfile } from '../server/app'
import { startStudio } from '../server/studio'
import type { OpenedStore } from '../server/credentials/store'

let scratch: string
let server: Server
let url: string

async function note(vault: string, path: string, lines: string[]) {
  await mkdir(join(scratch, vault, path, '..'), { recursive: true })
  await writeFile(join(scratch, vault, path), lines.join('\n'))
}

async function listen(profiles?: StudioProfile[], ideaLake?: { ideas?: string }) {
  await listening(createStudioServer({ staticDir: join(scratch, 'public'), ...(profiles ? { profiles } : {}), ...(ideaLake && { ideaLake }) }))
}

async function listening(next: Server) {
  server = next
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

const openStore = async (): Promise<OpenedStore> => ({ available: false, name: 'Test store', reason: 'not in tests' })
/** Studio as it starts, from `env`, in the scratch folder. */
const start = async (env: NodeJS.ProcessEnv) => listening((await startStudio({ env, cwd: scratch, staticDir: scratch, openStore, home: scratch })).server)
const NO_FOLDER = {
  configured: false,
  reason: "No ideas folder: set Ideas, the folder of the idea notes in your vault, in this profile's Settings (STUDIO_IDEAS for a profile set up by environment variables).",
}

/** Every card carries its note's version. */
const VERSION = expect.stringMatching(/^[0-9a-f]{64}$/)

const ideas = async (path = '/api/ideas') => {
  const response = await fetch(url + path)
  return { status: response.status, body: await response.json() }
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-lake-')))
  await note('spati', 'Modelli/Idea - Seed round.md', [
    '---',
    'tipo: idea',
    'stato: Idea',
    'formato: Da decidere',
    'formato_proposto: Carosello',
    'priorità: subito',
    'gancio: "Chi paga il seed?"',
    '---',
    '# Seed round',
  ])
  await note('spati', 'Sicurezza/Bozza - Phishing kits.md', [
    '---',
    'tipo: idea',
    'stato: Bozza',
    'formato_proposto: Reel',
    'priorita: subito',
    '---',
    '',
    '# Phishing kits',
    '',
    '**Quanto costa un kit di phishing?**',
    '',
    '## Spunto',
    '',
    '**Not the hook: below another heading.**',
  ])
  await note('spati', 'Sicurezza/Idea - Deepfake calls.md', ['---', 'tipo: idea', 'stato: Da girare', 'priorità: dopo', '---', '# Deepfake calls', '', 'Plain text, no hook.'])
  await note('spati', 'Modelli/Idea - Quantum chips.md', ['---', 'tipo: idea', 'stato: In attesa di novità', 'riprendere_se: "Google annuncia Willow 2"', '---'])
  await note('spati', 'Modelli/Idea - Crypto ETF.md', ['---', 'tipo: idea', 'stato: Scartata', 'motivo: Già fatto da tutti', '---'])
  await note('spati', 'Scienza/Idea - Broken.md', ['---', 'tipo: idea', 'stato: Forse', '---'])
  await note('spati', 'Indice.md', ['---', 'tipo: indice', '---'])
  await note('auxio', 'Business/Idea - Pricing.md', ['---', 'tipo: idea', 'stato: Pubblicato', '---'])
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('GET /api/ideas', () => {
  it('lists the ideas of the source with their stage, section, proposed format, priority and hook, when to pick an idea On hold up again, why one was discarded, and the notes it cannot read', async () => {
    await listen(undefined, { ideas: join(scratch, 'spati') })

    const { status, body } = await ideas()

    expect(status).toBe(200)
    expect(body).toEqual({
      configured: true,
      stages: [
        { value: 'Idea', label: 'Idea' },
        { value: 'Bozza', label: 'Outline' },
        { value: 'Copione', label: 'Script' },
        { value: 'Da girare', label: 'To shoot' },
        { value: 'Programmato', label: 'Scheduled' },
        { value: 'Pubblicato', label: 'Published' },
        { value: 'In attesa di novità', label: 'On hold' },
        { value: 'Scartata', label: 'Discarded' },
      ],
      sections: ['Modelli', 'Sicurezza'],
      ideas: [
        { path: 'Modelli/Idea - Crypto ETF.md', title: 'Crypto ETF', section: 'Modelli', stage: 'Scartata', reason: 'Già fatto da tutti', version: VERSION },
        { path: 'Modelli/Idea - Quantum chips.md', title: 'Quantum chips', section: 'Modelli', stage: 'In attesa di novità', resumeIf: 'Google annuncia Willow 2', version: VERSION },
        { path: 'Modelli/Idea - Seed round.md', title: 'Seed round', section: 'Modelli', stage: 'Idea', format: 'Carosello', priority: 'subito', hook: 'Chi paga il seed?', version: VERSION },
        { path: 'Sicurezza/Bozza - Phishing kits.md', title: 'Phishing kits', section: 'Sicurezza', stage: 'Bozza', format: 'Reel', priority: 'subito', hook: 'Quanto costa un kit di phishing?', version: VERSION },
        { path: 'Sicurezza/Idea - Deepfake calls.md', title: 'Deepfake calls', section: 'Sicurezza', stage: 'Da girare', version: VERSION },
      ],
      problems: [{ path: 'Scienza/Idea - Broken.md', reason: 'unknown stage "Forse"' }],
    })
  })

  it("gives each card the note's version, the one a stage change sends back", async () => {
    await listen(undefined, { ideas: join(scratch, 'spati') })
    const path = 'Modelli/Idea - Seed round.md'

    const card = (await ideas()).body.ideas.find((idea: { path: string }) => idea.path === path)
    const note = await (await fetch(`${url}/api/ideas/note?path=${encodeURIComponent(path)}`)).json()

    expect(card.version).toMatch(/^[0-9a-f]{64}$/)
    expect(card.version).toBe(note.version)
  })

  it('serves each profile its own ideas', async () => {
    const profile = (id: string) => ({ id, label: id, publishing: {}, ideaLake: { ideas: join(scratch, id) } })
    await listen([profile('spati'), profile('auxio')])

    expect((await ideas('/api/p/spati/ideas')).body.ideas.map((idea: { title: string }) => idea.title)).toEqual(['Crypto ETF', 'Quantum chips', 'Seed round', 'Phishing kits', 'Deepfake calls'])
    expect((await ideas('/api/p/auxio/ideas')).body.ideas).toEqual([
      { path: 'Business/Idea - Pricing.md', title: 'Pricing', section: 'Business', stage: 'Pubblicato', version: VERSION },
    ])
  })

  it('reads the ideas folder of STUDIO_IDEAS', async () => {
    await mkdir(join(scratch, 'content'))
    await start({ STUDIO_CONTENT: 'content', STUDIO_IDEAS: 'auxio' })

    expect((await ideas()).body.ideas.map((idea: { title: string }) => idea.title)).toEqual(['Pricing'])
  })

  it("reads the ideas folder set in a profile's Settings", async () => {
    await mkdir(join(scratch, 'page/content'), { recursive: true })
    await start({ STUDIO_APP_DATA: join(scratch, 'app-data') })
    const saved = await fetch(url + '/api/setup/profiles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ handle: 'auxio.it', timeZone: 'Europe/Rome', project: join(scratch, 'page'), folders: { content: join(scratch, 'page/content') }, ideaLake: { ideas: join(scratch, 'auxio') } }),
    })
    expect(saved.status).toBe(200)

    expect((await ideas('/api/p/auxio-it/ideas')).body.ideas.map((idea: { title: string }) => idea.title)).toEqual(['Pricing'])
  })

  it('says what to set, and where, when the profile has no ideas folder', async () => {
    await listen()

    expect(await ideas()).toEqual({ status: 200, body: NO_FOLDER })
  })

  it('takes an ideas file for no ideas folder', async () => {
    await writeFile(join(scratch, 'Ideas.md'), '## Theme\n- [[seed-round]]\n')
    await mkdir(join(scratch, 'content'))
    await start({ STUDIO_CONTENT: 'content', STUDIO_IDEAS: 'Ideas.md' })

    expect(await ideas()).toEqual({ status: 200, body: NO_FOLDER })
  })
})
