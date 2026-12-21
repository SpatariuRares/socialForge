import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer, type StudioProfile } from '../server/app'

let scratch: string
let server: Server
let url: string

async function note(vault: string, path: string, lines: string[]) {
  await mkdir(join(scratch, vault, path, '..'), { recursive: true })
  await writeFile(join(scratch, vault, path), lines.join('\n'))
}

async function listen(profiles?: StudioProfile[], ideaLake?: { source?: string }) {
  server = createStudioServer({ staticDir: join(scratch, 'public'), ...(profiles ? { profiles } : {}), ...(ideaLake && { ideaLake }) })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

const ideas = async (path = '/api/ideas') => {
  const response = await fetch(url + path)
  return { status: response.status, body: await response.json() }
}

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-idea-lake-'))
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
  await note('spati', 'Scienza/Idea - Broken.md', ['---', 'tipo: idea', 'stato: Forse', '---'])
  await note('spati', 'Indice.md', ['---', 'tipo: indice', '---'])
  await note('auxio', 'Business/Idea - Pricing.md', ['---', 'tipo: idea', 'stato: Pubblicato', '---'])
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('GET /api/ideas', () => {
  it('lists the ideas of the source with their stage, section, proposed format, priority and hook, and the notes it cannot read', async () => {
    await listen(undefined, { source: join(scratch, 'spati') })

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
        { path: 'Modelli/Idea - Seed round.md', title: 'Seed round', section: 'Modelli', stage: 'Idea', format: 'Carosello', priority: 'subito', hook: 'Chi paga il seed?' },
        { path: 'Sicurezza/Bozza - Phishing kits.md', title: 'Phishing kits', section: 'Sicurezza', stage: 'Bozza', format: 'Reel', priority: 'subito', hook: 'Quanto costa un kit di phishing?' },
        { path: 'Sicurezza/Idea - Deepfake calls.md', title: 'Deepfake calls', section: 'Sicurezza', stage: 'Da girare' },
      ],
      problems: [{ path: 'Scienza/Idea - Broken.md', reason: 'unknown stage "Forse"' }],
    })
  })

  it('serves each profile its own ideas', async () => {
    const profile = (id: string) => ({ id, label: id, publishing: { ideaLake: { source: join(scratch, id) } } })
    await listen([profile('spati'), profile('auxio')])

    expect((await ideas('/api/p/spati/ideas')).body.ideas.map((idea: { title: string }) => idea.title)).toEqual(['Seed round', 'Phishing kits', 'Deepfake calls'])
    expect((await ideas('/api/p/auxio/ideas')).body.ideas).toEqual([
      { path: 'Business/Idea - Pricing.md', title: 'Pricing', section: 'Business', stage: 'Pubblicato' },
    ])
  })

  it('says what to set when the profile has no ideas source', async () => {
    await listen()

    expect(await ideas()).toEqual({
      status: 200,
      body: { configured: false, setting: 'STUDIO_IDEAS', reason: 'No ideas source: set STUDIO_IDEAS to the folder of the idea notes in your vault, then restart Studio.' },
    })
  })

  it('says the ideas source must be a folder when it is an ideas file', async () => {
    await writeFile(join(scratch, 'Ideas.md'), '## Theme\n- [[seed-round]]\n')
    await listen(undefined, { source: join(scratch, 'Ideas.md') })

    expect((await ideas()).body).toEqual({
      configured: false,
      setting: 'STUDIO_IDEAS',
      reason: `The ideas source ${join(scratch, 'Ideas.md')} is a file: the Idea Lake reads a folder of idea notes. Set STUDIO_IDEAS to that folder, then restart Studio.`,
    })
  })
})
