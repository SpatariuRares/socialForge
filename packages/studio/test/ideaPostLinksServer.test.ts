import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { createProfileCalendar } from '../server/publishing/profileCalendar'

let scratch: string
let server: Server
let url: string

const TODAY = '2026-12-19'
const ARIA = 'Modelli/Idea - Mazda Aria.md'
const ARIA_NOTE = ['---', 'tipo: idea', 'stato: Bozza', 'formato_proposto: Reel', 'updated: 2026-11-02', '---', '# Mazda Aria', '', 'Notes.', ''].join('\n')

const ideasFolder = (path = '') => join(scratch, 'Vault', 'Idee', path)
const content = (path = '') => join(scratch, 'page', 'content', path)
const onDisk = (path: string) => readFile(ideasFolder(path), 'utf8')

async function file(path: string, text: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, text)
}

/** Every file and folder below `root`, sorted: what "no post folder is created" compares. */
async function tree(root: string): Promise<string[]> {
  return (await readdir(root, { recursive: true })).map(String).sort()
}

async function listen() {
  const loadCalendar = createProfileCalendar({ project: { contentDir: content() }, today: () => TODAY }).forDisplay
  server = createStudioServer({ staticDir: join(scratch, 'public'), loadCalendar, today: () => TODAY, ideaLake: { ideas: ideasFolder(), vault: join(scratch, 'Vault') } })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

const get = async (path: string) => {
  const response = await fetch(url + path)
  return { status: response.status, body: await response.json() }
}

const link = async (body: unknown) => {
  const response = await fetch(`${url}/api/ideas/links`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}

const versionOf = async (path: string) => (await get(`/api/ideas/note?path=${encodeURIComponent(path)}`)).body.version as string

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-links-')))
  await file(ideasFolder(ARIA), ARIA_NOTE)
  await file(content('drafts/2026-12-28-mazda-aria/copy.json'), JSON.stringify({ name: 'Mazda Aria', formats: ['reel'] }))
  await file(content('approved/mazda-aria-v2/copy.json'), JSON.stringify({ name: 'Mazda Aria, take two', formats: ['reel'] }))
  await file(content('drafts/seed-round/copy.json'), JSON.stringify({ name: 'Seed round' }))
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('GET /api/ideas/post-choices', () => {
  it("lists the profile's post folders and candidates, by their ReelForge post id", async () => {
    await listen()

    const { status, body } = await get('/api/ideas/post-choices')

    expect(status).toBe(200)
    expect(body.posts).toEqual([
      { id: 'mazda-aria', name: 'Mazda Aria', date: '2026-12-28' },
      { id: 'mazda-aria-v2', name: 'Mazda Aria, take two', candidate: true },
      { id: 'seed-round', name: 'Seed round', candidate: true },
    ])
  })
})

describe('PUT /api/ideas/links', () => {
  it('writes one linked post as one quoted id in reelforge, sets updated, and the ideas list and details show it', async () => {
    await listen()
    const before = await tree(content())

    const { status, body } = await link({ path: ARIA, version: await versionOf(ARIA), posts: ['mazda-aria'] })

    expect(status).toBe(200)
    expect(body.posts).toEqual(['mazda-aria'])
    expect(await onDisk(ARIA)).toBe(['---', 'tipo: idea', 'stato: Bozza', 'formato_proposto: Reel', `updated: ${TODAY}`, 'reelforge: "mazda-aria"', '---', '# Mazda Aria', '', 'Notes.', ''].join('\n'))
    expect((await get(`/api/ideas/note?path=${encodeURIComponent(ARIA)}`)).body.posts).toEqual(['mazda-aria'])
    expect((await get('/api/ideas')).body.ideas[0].posts).toEqual(['mazda-aria'])
    expect(await tree(content())).toEqual(before)
  })

  it('writes several linked posts as a list, and removing a link updates it until the field is gone', async () => {
    await listen()

    await link({ path: ARIA, version: await versionOf(ARIA), posts: ['mazda-aria', 'mazda-aria-v2'] })
    expect(await onDisk(ARIA)).toContain(['reelforge:', '  - "mazda-aria"', '  - "mazda-aria-v2"', '---'].join('\n'))

    const one = await link({ path: ARIA, version: await versionOf(ARIA), posts: ['mazda-aria-v2'] })
    expect(one.body.posts).toEqual(['mazda-aria-v2'])
    expect(await onDisk(ARIA)).toContain('reelforge: "mazda-aria-v2"\n---')
    expect(await onDisk(ARIA)).not.toContain('  - ')

    const none = await link({ path: ARIA, version: await versionOf(ARIA), posts: [] })
    expect(none.status).toBe(200)
    expect(none.body).not.toHaveProperty('posts')
    expect(await onDisk(ARIA)).not.toContain('reelforge')
    expect((await get('/api/ideas')).body.ideas[0]).not.toHaveProperty('posts')
  })

  it('reads the links a note already has, wikilinks included, and keeps one whose post is gone when another is removed', async () => {
    await file(ideasFolder(ARIA), ARIA_NOTE.replace('updated: 2026-11-02', 'reelforge:\n  - "[[mazda-aria]]"\n  - old-cut\n  - seed-round'))
    await listen()

    expect((await get(`/api/ideas/note?path=${encodeURIComponent(ARIA)}`)).body.posts).toEqual(['mazda-aria', 'old-cut', 'seed-round'])
    const { status } = await link({ path: ARIA, version: await versionOf(ARIA), posts: ['mazda-aria', 'old-cut'] })

    expect(status).toBe(200)
    expect(await onDisk(ARIA)).toContain(['reelforge:', '  - "mazda-aria"', '  - "old-cut"', `updated: ${TODAY}`].join('\n'))
  })

  it('refuses a post that is not among the choices, and leaves the note as it was', async () => {
    await listen()

    const { status, body } = await link({ path: ARIA, version: await versionOf(ARIA), posts: ['made-up'] })

    expect(status).toBe(400)
    expect(body.code).toBe('invalid')
    expect(await onDisk(ARIA)).toBe(ARIA_NOTE)
  })

  it('answers 409 changed-outside-studio when the note changed since it was read, like a save', async () => {
    await listen()
    const version = await versionOf(ARIA)
    await file(ideasFolder(ARIA), ARIA_NOTE + 'Edited in Obsidian.\n')

    const { status, body } = await link({ path: ARIA, version, posts: ['mazda-aria'] })

    expect(status).toBe(409)
    expect(body.code).toBe('changed-outside-studio')
    expect(await onDisk(ARIA)).toBe(ARIA_NOTE + 'Edited in Obsidian.\n')
  })
})
