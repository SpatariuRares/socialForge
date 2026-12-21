import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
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

const ideasFolder = (path = '') => join(scratch, 'Vault', 'Idee', path)
const content = (path = '') => join(scratch, 'page', 'content', path)
const queue = (path = '') => join(scratch, 'page', 'queue', path)
const onDisk = (path: string) => readFile(ideasFolder(path), 'utf8')

async function file(path: string, text: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, text)
}

const note = (fields: string[], title: string) => ['---', 'tipo: idea', ...fields, 'updated: 2026-11-02', '---', `# ${title}`, '', 'Notes.', ''].join('\n')

/** A queue manifest item, as Studio queues it, for the post folder `cf`. */
const queued = (id: string, cf: string) => ({
  id,
  kind: 'reel',
  at: '2026-12-28T18:30:00+01:00',
  name: id,
  cf,
  caption: 'A caption.',
  files: [`https://media.example.org/${'a'.repeat(32)}/${id}.mp4`],
  keys: [`${'a'.repeat(32)}/${id}.mp4`],
})

const ARIA = 'Modelli/Bozza - Mazda Aria.md'
const SEED = 'Startup/Bozza - Seed round.md'
const ORBIT = 'Spazio/Idea - Orbit.md'
const PIER = 'Modelli/Idea - New pier.md'
const LATER = 'Modelli/Idea - Mazda later.md'
const BROKEN = 'Modelli/Idea - Broken.md'
const PLAIN = 'Spazio/Idea - Unlinked.md'

async function listen() {
  const loadCalendar = createProfileCalendar({ project: { contentDir: content() }, queue: { dir: queue() }, today: () => TODAY }).forDisplay
  server = createStudioServer({ staticDir: join(scratch, 'public'), loadCalendar, today: () => TODAY, ideaLake: { ideas: ideasFolder(), vault: join(scratch, 'Vault') } })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

const get = async (path: string) => {
  const response = await fetch(url + path)
  return { status: response.status, body: await response.json() }
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-follow-')))
  // Queued: mazda-aria. Published: seed-round. Planned, not queued: orbit.
  await file(content('approved/2026-12-28-mazda-aria/copy.json'), JSON.stringify({ name: 'Mazda Aria', formats: ['reel'] }))
  await file(queue('manifest.json'), JSON.stringify({ version: 1, items: [queued('2026-12-28-mazda-aria-reel', 'approved/2026-12-28-mazda-aria')] }))
  await file(
    content('published/2026-12-10-seed-round/publication.json'),
    JSON.stringify({ url: 'https://www.instagram.com/reel/SEEDROUND/', date: '2026-12-10', account: 'example.page', formats: ['reel'] }),
  )
  await file(content('published/2026-12-10-seed-round/copy.json'), JSON.stringify({ name: 'Seed round', formats: ['reel'] }))
  await file(content('approved/2026-12-30-orbit/copy.json'), JSON.stringify({ name: 'Orbit', formats: ['reel'] }))

  await file(ideasFolder(ARIA), note(['stato: Bozza', 'reelforge: mazda-aria'], 'Mazda Aria'))
  // Two posts: the published one is the most advanced.
  await file(ideasFolder(SEED), note(['stato: Copione', 'reelforge:', '  - mazda-aria', '  - seed-round'], 'Seed round'))
  await file(ideasFolder(ORBIT), note(['stato: Pubblicato', 'reelforge: orbit'], 'Orbit'))
  await file(ideasFolder(PIER), note(['stato: In attesa di novità', 'riprendere_se: the pier opens', 'reelforge: mazda-aria'], 'New pier'))
  await file(ideasFolder(LATER), note(['stato: Pubblicato', 'reelforge: mazda-aria'], 'Mazda later'))
  await file(ideasFolder(BROKEN), note(['stato: Boh', 'reelforge: mazda-aria'], 'Broken'))
  await file(ideasFolder(PLAIN), note(['stato: Idea'], 'Unlinked'))
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('the Idea Lake follows Publishing', () => {
  it('moves an idea whose linked post is Queued to Programmato, and one whose post is Published to Pubblicato, setting updated to today', async () => {
    await listen()

    expect((await get('/api/calendar')).status).toBe(200)

    expect(await onDisk(ARIA)).toBe(note(['stato: Programmato', 'reelforge: mazda-aria'], 'Mazda Aria').replace('updated: 2026-11-02', `updated: ${TODAY}`))
    expect(await onDisk(SEED)).toContain('stato: Pubblicato')
    expect(await onDisk(SEED)).toContain(`updated: ${TODAY}`)
  })

  it('renames an idea still at Idea to Bozza - X as it moves on, rewriting the links to it', async () => {
    const SPARK = 'Modelli/Idea - Spark.md'
    await file(ideasFolder(SPARK), note(['stato: Idea', 'reelforge: mazda-aria'], 'Spark'))
    await file(join(scratch, 'Vault', 'Indice.md'), 'Vedi [[Idee/Modelli/Idea - Spark]].\n')
    await listen()

    await get('/api/calendar')

    expect(await onDisk('Modelli/Bozza - Spark.md')).toContain('stato: Programmato')
    await expect(onDisk(SPARK)).rejects.toThrow()
    expect(await readFile(join(scratch, 'Vault', 'Indice.md'), 'utf8')).toBe('Vedi [[Idee/Modelli/Bozza - Spark]].\n')
  })

  it('moves an idea at Programmato whose post is now Published to Pubblicato', async () => {
    const AGAIN = 'Startup/Bozza - Seed again.md'
    await file(ideasFolder(AGAIN), note(['stato: Programmato', 'reelforge: seed-round'], 'Seed again'))
    await listen()

    await get('/api/calendar')

    expect(await onDisk(AGAIN)).toContain('stato: Pubblicato')
  })

  it('moves the ideas when the ideas list is read, and the board shows the new stages', async () => {
    await listen()

    const { body } = await get('/api/ideas')

    const stageOf = (path: string) => body.ideas.find((idea: { path: string }) => idea.path === path)?.stage
    expect(stageOf(ARIA)).toBe('Programmato')
    expect(stageOf(SEED)).toBe('Pubblicato')
    expect(await onDisk(ARIA)).toContain('stato: Programmato')
  })

  it('never changes an idea at a later or contradicting stage, an unlinked idea or an unreadable note', async () => {
    const before = await Promise.all([ORBIT, PIER, LATER, BROKEN, PLAIN].map(onDisk))
    await listen()

    await get('/api/calendar')
    await get('/api/ideas')

    expect(await Promise.all([ORBIT, PIER, LATER, BROKEN, PLAIN].map(onDisk))).toEqual(before)
  })

  it('lists in Needs attention each idea whose stage disagrees with its post, and the idea notes it cannot read', async () => {
    await listen()

    const { body } = await get('/api/calendar')

    const ideas = body.attention.filter((item: { kind: string }) => item.kind.startsWith('idea-'))
    expect(ideas).toEqual([
      { kind: 'idea-unreadable', path: BROKEN, message: 'Studio cannot read this idea note: unknown stage "Boh"' },
      {
        kind: 'idea-stage',
        path: LATER,
        message: 'the idea is Published, but its post "Mazda Aria" is Queued: Studio leaves the stage as it is, change it in the Idea Lake if it is wrong',
      },
      {
        kind: 'idea-stage',
        path: PIER,
        message: 'the idea is On hold, but its post "Mazda Aria" is Queued: Studio leaves the stage as it is, change it in the Idea Lake if it is wrong',
      },
      {
        kind: 'idea-stage',
        path: ORBIT,
        message: 'the idea is Published, but its post "Orbit" is Draft: Studio leaves the stage as it is, change it in the Idea Lake if it is wrong',
      },
    ])
  })

  it('is idempotent: a second load writes nothing and reports the same', async () => {
    await listen()
    const first = await get('/api/calendar')
    const notes = await Promise.all([ARIA, SEED].map(onDisk))

    const second = await get('/api/calendar')

    expect(await Promise.all([ARIA, SEED].map(onDisk))).toEqual(notes)
    expect(second.body.attention).toEqual(first.body.attention)
  })

  describe('a Failed post', () => {
    const FERRY = 'Modelli/Bozza - River ferry.md'
    const FERRY_ITEM = '2026-12-28-river-ferry-reel'
    /** A round report of now saying the publisher could not post `id`. */
    const failedRound = (id: string) => {
      const at = new Date().toISOString()
      return file(queue(`reports/${at.replaceAll(':', '_')}.json`), JSON.stringify({ version: 1, at, published: [], already: [], postponed: [], failed: [{ id, error: 'the media URL answered 404' }] }))
    }
    const items = (...extra: object[]) =>
      file(queue('manifest.json'), JSON.stringify({ version: 1, items: [queued('2026-12-28-mazda-aria-reel', 'approved/2026-12-28-mazda-aria'), ...extra] }))

    beforeEach(async () => {
      await file(content('approved/2026-12-28-river-ferry/copy.json'), JSON.stringify({ name: 'River ferry', formats: ['reel'] }))
      await failedRound(FERRY_ITEM)
    })

    it('still in the queue counts as queued: its idea moves to Programmato', async () => {
      await items(queued(FERRY_ITEM, 'approved/2026-12-28-river-ferry'))
      await file(ideasFolder(FERRY), note(['stato: Bozza', 'reelforge: river-ferry'], 'River ferry'))
      await listen()

      await get('/api/calendar')

      expect(await onDisk(FERRY)).toContain('stato: Programmato')
    })

    it('that was published anyway counts as Published: its idea moves to Pubblicato', async () => {
      await items(queued(FERRY_ITEM, 'approved/2026-12-28-river-ferry'))
      await rm(content('approved/2026-12-28-river-ferry'), { recursive: true })
      await file(content('published/2026-12-28-river-ferry/copy.json'), JSON.stringify({ name: 'River ferry', formats: ['reel'] }))
      await file(
        content('published/2026-12-28-river-ferry/publication.json'),
        JSON.stringify({ url: 'https://www.instagram.com/reel/FERRY/', date: '2026-12-28', account: 'example.page', formats: ['reel'] }),
      )
      await file(ideasFolder(FERRY), note(['stato: Bozza', 'reelforge: river-ferry'], 'River ferry'))
      await listen()

      await get('/api/calendar')

      expect(await onDisk(FERRY)).toContain('stato: Pubblicato')
    })

    it('pulled back out of the queue does not hold its idea at Programmato: the mismatch is in Needs attention', async () => {
      await items()
      await file(ideasFolder(FERRY), note(['stato: Programmato', 'reelforge: river-ferry'], 'River ferry'))
      const before = await onDisk(FERRY)
      await listen()

      const { body } = await get('/api/calendar')

      expect(await onDisk(FERRY)).toBe(before)
      expect(body.attention).toContainEqual({
        kind: 'idea-stage',
        path: FERRY,
        message: 'the idea is Scheduled, but its post "River ferry" is Draft: Studio leaves the stage as it is, change it in the Idea Lake if it is wrong',
      })
    })
  })
})
