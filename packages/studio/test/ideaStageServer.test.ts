import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'

let scratch: string
let server: Server
let url: string

const SEED = 'Modelli/Idea - Seed round.md'
const BOZZA = 'Modelli/Bozza - Seed round.md'
const SEED_NOTE = ['---', 'tipo: idea', 'stato: Idea', 'formato_proposto: Carosello', 'umore: curioso', 'updated: 2026-11-02', '---', '# Seed round', '', 'Research.', ''].join('\n')

const ideasFolder = (path = '') => join(scratch, 'Vault', 'Idee', path)
const onDisk = (path: string) => readFile(ideasFolder(path), 'utf8')

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-stage-')))
  await mkdir(ideasFolder('Modelli'), { recursive: true })
  await writeFile(ideasFolder(SEED), SEED_NOTE)
  server = createStudioServer({ staticDir: join(scratch, 'public'), ideaLake: { vault: join(scratch, 'Vault'), ideas: ideasFolder() }, today: () => '2030-01-02' })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

const version = async (path: string) => (await (await fetch(`${url}/api/ideas/note?path=${encodeURIComponent(path)}`)).json()).version as string

const change = async (body: unknown) => {
  const response = await fetch(`${url}/api/ideas/stage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}

/** The note as it would be with these frontmatter lines in place of `stato` and `updated`. */
const seedWith = (...lines: string[]) =>
  ['---', 'tipo: idea', ...lines.filter((line) => line.startsWith('stato:')), 'formato_proposto: Carosello', 'umore: curioso', 'updated: 2030-01-02', ...lines.filter((line) => !line.startsWith('stato:')), '---', '# Seed round', '', 'Research.', ''].join('\n')

describe('POST /api/ideas/stage', () => {
  it("sets any stage by hand, writing only stato and the profile's today in updated", async () => {
    const { status, body } = await change({ path: SEED, version: await version(SEED), stage: 'Pubblicato' })

    expect(status).toBe(200)
    // Past Idea the note is named Bozza - X (see ideaRenameServer.test.ts).
    expect(body).toMatchObject({ path: BOZZA, stage: 'Pubblicato', version: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(await onDisk(BOZZA)).toBe(seedWith('stato: Pubblicato'))
    expect(await readdir(ideasFolder('Modelli'))).toEqual(['Bozza - Seed round.md'])
  })

  it('asks when to pick an idea On hold up again, writes riprendere_se, and clears it when the idea comes back', async () => {
    expect(await change({ path: SEED, version: await version(SEED), stage: 'In attesa di novità' })).toEqual({
      status: 400,
      body: { code: 'invalid', error: 'Moving to On hold asks: Pick it up again if' },
    })
    expect(await onDisk(SEED)).toBe(SEED_NOTE)

    const held = await change({ path: SEED, version: await version(SEED), stage: 'In attesa di novità', answers: { resumeIf: 'esce GPT-6' } })
    expect(held.status).toBe(200)
    expect(await onDisk(SEED)).toBe(seedWith('stato: In attesa di novità', 'riprendere_se: esce GPT-6'))

    expect((await change({ path: SEED, version: held.body.version, stage: 'Bozza' })).status).toBe(200)
    expect(await onDisk(BOZZA)).toBe(seedWith('stato: Bozza'))
  })

  it('asks why an idea is discarded, writes motivo and Scartata keeping the note, and brings it back', async () => {
    expect((await change({ path: SEED, version: await version(SEED), stage: 'Scartata', answers: { reason: '  ' } })).status).toBe(400)

    const discarded = await change({ path: SEED, version: await version(SEED), stage: 'Scartata', answers: { reason: 'già fatto da altri' } })
    expect(discarded.status).toBe(200)
    expect(discarded.body.stage).toBe('Scartata')
    expect(await onDisk(SEED)).toBe(seedWith('stato: Scartata', 'motivo: già fatto da altri'))

    expect((await change({ path: SEED, version: discarded.body.version, stage: 'Idea' })).status).toBe(200)
    expect(await onDisk(SEED)).toBe(seedWith('stato: Idea'))
  })

  it('refuses a change over a note changed outside Studio, like a save, and leaves the note as it is', async () => {
    const read = await version(SEED)
    const edited = SEED_NOTE.replace('Research.', 'Edited in Obsidian.')
    await writeFile(ideasFolder(SEED), edited)

    expect(await change({ path: SEED, version: read, stage: 'Bozza' })).toEqual({
      status: 409,
      body: { code: 'changed-outside-studio', error: 'The note changed outside Studio since it was read: reload it before saving.' },
    })
    expect(await onDisk(SEED)).toBe(edited)
  })

  it('refuses an unknown stage, the stage the idea already has, a note that is not an idea, and an unconfigured source', async () => {
    const read = await version(SEED)
    expect(await change({ path: SEED, version: read, stage: 'Archiviata' })).toEqual({ status: 400, body: { code: 'invalid', error: 'Unknown stage "Archiviata"' } })
    expect(await change({ path: SEED, version: read, stage: 'Idea' })).toEqual({ status: 400, body: { code: 'invalid', error: 'The idea is already at Idea' } })
    expect((await change({ path: '../Altro.md', version: read, stage: 'Bozza' })).status).toBe(404)
    expect(await onDisk(SEED)).toBe(SEED_NOTE)

    await new Promise<void>((resolve) => server.close(() => resolve()))
    server = createStudioServer({ staticDir: join(scratch, 'public'), ideaLake: {} })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    expect(await change({ path: SEED, version: read, stage: 'Bozza' })).toMatchObject({ status: 404, body: { code: 'not-configured' } })
  })
})
