import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import type { IdeaLakePaths } from '../shared/setup'

let scratch: string
let server: Server
let url: string

const TODAY = '2030-01-02'

const vault = (path = '') => join(scratch, 'Vault', ...path.split('/').filter(Boolean))
const ideas = (path = '') => vault(`Spati/Idee/${path}`)
const onDisk = (file: string) => readFile(file, 'utf8')

const REELS = 'Spati/Reel/Copioni'
const CAROUSELS = 'Spati/Caroselli/Copioni'

const PATHS = (): IdeaLakePaths => ({
  vault: vault(),
  ideas: ideas(),
  reelScripts: vault(REELS),
  reelScheduled: vault('Spati/Reel/Programmati'),
  reelPublished: vault('Spati/Reel/Pubblicati'),
  carouselScripts: vault(CAROUSELS),
  carouselScheduled: vault('Spati/Caroselli/Programmati'),
  carouselPublished: vault('Spati/Caroselli/Pubblicati'),
})

const SEED = 'Modelli/Bozza - Seed round.md'
const ORBIT = 'Spazio/Bozza - Orbit.md'
const PLAIN = 'Spazio/Bozza - Plain.md'
const LOST = 'Spazio/Bozza - Lost.md'

const idea = (stage: string, script: string | undefined, extra: string[] = []) =>
  [
    '---',
    'tipo: idea',
    'formato: Da decidere',
    `stato: ${stage}`,
    ...extra,
    'updated: 2026-11-02',
    ...(script ? [`copione: "[[${script}]]"`] : []),
    '---',
    '',
    '# Title',
    '',
    ...(script ? [`[[${script}|Apri il copione]]`] : []),
    '',
  ].join('\n')

const script = (format: string, stage: string, ideaLink: string, extra: string[] = []) =>
  ['---', 'tipo: copione', `idea: "[[${ideaLink}]]"`, `formato: ${format}`, `stato: ${stage}`, ...extra, 'created: 2026-11-01', 'updated: 2026-11-02', '---', '', '# Script', ''].join('\n')

const SEED_SCRIPT = `${REELS}/Reel - Copione - Seed round`
const ORBIT_SCRIPT = `${CAROUSELS}/Carosello - Copione - Orbit`
const RUNNING_ORDER = 'Spati/Reel/Scalette/2026-12-22 - Reel - Copioni da registrare.md'

async function file(path: string, text: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, text)
}

async function start(paths: IdeaLakePaths, extra: Partial<Parameters<typeof createStudioServer>[0]> = {}) {
  server = createStudioServer({ staticDir: join(scratch, 'public'), ideaLake: paths, today: () => TODAY, ...extra })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-script-moves-')))
  for (const folder of Object.values(PATHS())) await mkdir(folder!, { recursive: true })
  await file(ideas(SEED), idea('Copione', SEED_SCRIPT))
  await file(vault(`${SEED_SCRIPT}.md`), script('Reel', 'Copione', 'Spati/Idee/Modelli/Bozza - Seed round'))
  await file(ideas(ORBIT), idea('Copione', ORBIT_SCRIPT))
  await file(vault(`${ORBIT_SCRIPT}.md`), script('Carosello', 'Copione', 'Spati/Idee/Spazio/Bozza - Orbit'))
  await file(ideas(PLAIN), idea('Copione', undefined))
  await file(ideas(LOST), idea('Copione', `${REELS}/Reel - Copione - Lost`))
  // Another script already recorded on that day, first of the running order.
  await file(vault(`${REELS}/Reel - Copione da girare - 22 dicembre - 01 - Other.md`), script('Reel', 'Da girare', 'Spati/Idee/Modelli/Bozza - Other'))
  await file(vault(RUNNING_ORDER), ['# Running order', '', `1. [[${SEED_SCRIPT}]]`, `2. [[${ORBIT_SCRIPT}|Orbit]]`, ''].join('\n'))
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

const version = async (path: string) => (await (await fetch(`${url}/api/ideas/note?path=${encodeURIComponent(path)}`)).json()).version as string

const move = async (path: string, stage: string, answers?: Record<string, string>) => {
  const response = await fetch(`${url}/api/ideas/stage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path, version: await version(path), stage, ...(answers && { answers }) }),
  })
  return { status: response.status, body: await response.json() }
}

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

describe('moving an idea to To shoot', () => {
  beforeEach(() => start(PATHS()))

  it('asks the recording date: without it, or with something that is not a date, it is refused and nothing changes', async () => {
    const before = await snapshot()
    expect(await move(SEED, 'Da girare')).toEqual({ status: 400, body: { code: 'invalid', error: 'Moving to To shoot asks: Recording date' } })
    expect(await move(SEED, 'Da girare', { recording: 'Tuesday' })).toEqual({
      status: 400,
      body: { code: 'invalid', error: 'The recording date is a date as YYYY-MM-DD, not "Tuesday"' },
    })
    expect(await move(SEED, 'Da girare', { recording: '2026-02-30' })).toMatchObject({ status: 400 })
    expect(await snapshot()).toEqual(before)
  })

  it('writes registrazione on the idea and renames its script note with the date and the next number of that day, every link rewritten', async () => {
    const { status, body } = await move(SEED, 'Da girare', { recording: '2026-12-22' })

    expect(status).toBe(200)
    expect(body).toMatchObject({ path: SEED, stage: 'Da girare' })
    const renamed = `${REELS}/Reel - Copione da girare - 22 dicembre - 02 - Seed round`
    expect((await readdir(vault(REELS))).sort()).toEqual(['Reel - Copione da girare - 22 dicembre - 01 - Other.md', 'Reel - Copione da girare - 22 dicembre - 02 - Seed round.md'])
    // The idea stays where it is and only changes its fields; its links follow the script.
    expect(await onDisk(ideas(SEED))).toBe(
      idea('Copione', renamed).replace('stato: Copione', 'stato: Da girare').replace('updated: 2026-11-02', 'updated: 2030-01-02').replace('---\n\n#', 'registrazione: 2026-12-22\n---\n\n#'),
    )
    expect(await onDisk(vault(`${renamed}.md`))).toBe(
      script('Reel', 'Da girare', 'Spati/Idee/Modelli/Bozza - Seed round').replace('updated: 2026-11-02', 'updated: 2030-01-02').replace('---\n\n#', 'registrazione: 2026-12-22\n---\n\n#'),
    )
    expect(await onDisk(vault(RUNNING_ORDER))).toContain(`1. [[${renamed}]]`)
  })

  it('an idea whose day has no script yet gets number 01; a carousel is named the same way', async () => {
    await move(ORBIT, 'Da girare', { recording: '2027-01-05' })
    expect(await readdir(vault(CAROUSELS))).toEqual(['Carosello - Copione da girare - 5 gennaio - 01 - Orbit.md'])
    expect(await onDisk(vault(RUNNING_ORDER))).toContain(`2. [[${CAROUSELS}/Carosello - Copione da girare - 5 gennaio - 01 - Orbit|Orbit]]`)
  })
})

describe('moving an idea to Scheduled and Published', () => {
  beforeEach(() => start(PATHS()))

  it('a reel: the script note moves to the scheduled reels folder as "Reel - Programmato - X", then to the published one as "Reel - Pubblicato - X"', async () => {
    await move(SEED, 'Da girare', { recording: '2026-12-22' })
    expect((await move(SEED, 'Programmato')).status).toBe(200)
    expect(await readdir(vault('Spati/Reel/Programmati'))).toEqual(['Reel - Programmato - Seed round.md'])
    expect(await readdir(vault(REELS))).toEqual(['Reel - Copione da girare - 22 dicembre - 01 - Other.md'])
    const scheduled = await onDisk(vault('Spati/Reel/Programmati/Reel - Programmato - Seed round.md'))
    expect(scheduled).toContain('stato: Programmato')
    expect(scheduled).toContain('registrazione: 2026-12-22')

    expect((await move(SEED, 'Pubblicato')).status).toBe(200)
    expect(await readdir(vault('Spati/Reel/Programmati'))).toEqual([])
    expect(await readdir(vault('Spati/Reel/Pubblicati'))).toEqual(['Reel - Pubblicato - Seed round.md'])
    const published = 'Spati/Reel/Pubblicati/Reel - Pubblicato - Seed round'
    const ideaNote = await onDisk(ideas(SEED))
    expect(ideaNote).toContain(`copione: "[[${published}]]"`)
    expect(ideaNote).toContain(`[[${published}|Apri il copione]]`)
    expect(ideaNote).toContain('stato: Pubblicato')
    expect(await onDisk(vault(RUNNING_ORDER))).toContain(`1. [[${published}]]`)
  })

  it('a carousel: the script note moves to the scheduled carousels folder as "Carosello - Programmato - X", then "Carosello - Pubblicato - X"', async () => {
    await move(ORBIT, 'Programmato')
    expect(await readdir(vault('Spati/Caroselli/Programmati'))).toEqual(['Carosello - Programmato - Orbit.md'])
    expect(await onDisk(vault(RUNNING_ORDER))).toContain(`2. [[Spati/Caroselli/Programmati/Carosello - Programmato - Orbit|Orbit]]`)
    await move(ORBIT, 'Pubblicato')
    expect(await readdir(vault('Spati/Caroselli/Pubblicati'))).toEqual(['Carosello - Pubblicato - Orbit.md'])
    expect(await onDisk(ideas(ORBIT))).toContain('copione: "[[Spati/Caroselli/Pubblicati/Carosello - Pubblicato - Orbit]]"')
  })

  it('an idea without a script note only changes its fields', async () => {
    const before = await snapshot()
    expect((await move(PLAIN, 'Programmato')).status).toBe(200)
    const after = await snapshot()
    const changed = Object.keys(after).filter((path) => after[path] !== before[path])
    expect(changed).toEqual([`Spati/Idee/${PLAIN}`])
    expect(after[`Spati/Idee/${PLAIN}`]).toContain('stato: Programmato')
  })

  it('an idea whose script note is missing is refused, with nothing changed', async () => {
    const before = await snapshot()
    expect(await move(LOST, 'Programmato')).toEqual({
      status: 409,
      body: {
        code: 'missing-script',
        error: `The script note "${REELS}/Reel - Copione - Lost" that copione links is not in the vault: restore it or fix copione. Nothing was changed.`,
      },
    })
    expect(await snapshot()).toEqual(before)
  })

  it('a note already at the new name is refused, with nothing changed', async () => {
    await file(vault('Spati/Reel/Programmati/Reel - Programmato - Seed round.md'), '# Already here\n')
    const before = await snapshot()
    expect(await move(SEED, 'Programmato')).toEqual({
      status: 409,
      body: { code: 'name-collision', error: 'A note named "Reel - Programmato - Seed round" is already in Spati/Reel/Programmati: nothing was changed.' },
    })
    expect(await snapshot()).toEqual(before)
  })

  it('a missing scheduled folder setting is refused, with nothing changed', async () => {
    server.close()
    await start({ ...PATHS(), reelScheduled: undefined })
    const before = await snapshot()
    expect(await move(SEED, 'Programmato')).toEqual({
      status: 400,
      body: { code: 'missing-folder', error: "No Scheduled reel scripts folder: set it in this profile's Settings. Nothing was changed." },
    })
    expect(await snapshot()).toEqual(before)
  })
})

describe('without a vault root', () => {
  it('refuses to move a script note, and changes nothing', async () => {
    await start({ ...PATHS(), vault: undefined })
    const before = await snapshot()

    expect(await move(SEED, 'Programmato')).toEqual({
      status: 400,
      body: {
        code: 'no-vault',
        error: "Renaming or moving a note needs the vault, to rewrite the links to it: set Vault, the vault folder that holds the ideas folder, in this profile's Settings. Nothing was changed.",
      },
    })
    expect(await snapshot()).toEqual(before)
  })
})

describe('moving an idea back to an earlier stage', () => {
  beforeEach(() => start(PATHS()))

  it('back to Script puts the script note back in the scripts folder as "Reel - Copione - X" and removes registrazione', async () => {
    await move(SEED, 'Da girare', { recording: '2026-12-22' })
    await move(SEED, 'Pubblicato')
    expect((await move(SEED, 'Copione')).status).toBe(200)

    expect(await readdir(vault('Spati/Reel/Pubblicati'))).toEqual([])
    expect(await onDisk(vault(`${SEED_SCRIPT}.md`))).toBe(script('Reel', 'Copione', 'Spati/Idee/Modelli/Bozza - Seed round').replace('updated: 2026-11-02', 'updated: 2030-01-02'))
    expect(await onDisk(ideas(SEED))).toBe(idea('Copione', SEED_SCRIPT).replace('updated: 2026-11-02', 'updated: 2030-01-02'))
    expect(await onDisk(vault(RUNNING_ORDER))).toContain(`1. [[${SEED_SCRIPT}]]`)
  })

  it('back from Published to Scheduled, or to To shoot with a new date, follows the same rules', async () => {
    await move(ORBIT, 'Pubblicato')
    await move(ORBIT, 'Programmato')
    expect(await readdir(vault('Spati/Caroselli/Programmati'))).toEqual(['Carosello - Programmato - Orbit.md'])
    await move(ORBIT, 'Da girare', { recording: '2026-12-22' })
    expect(await readdir(vault(CAROUSELS))).toEqual(['Carosello - Copione da girare - 22 dicembre - 01 - Orbit.md'])
  })

  it('back to Outline, On hold or Discarded leaves the script note where it is', async () => {
    await move(SEED, 'Programmato')
    await move(SEED, 'Bozza')
    expect(await readdir(vault('Spati/Reel/Programmati'))).toEqual(['Reel - Programmato - Seed round.md'])
    expect(await onDisk(ideas(SEED))).toContain('stato: Bozza')
  })
})

describe('an idea following its post', () => {
  const content = (path = '') => join(scratch, 'page', 'content', path)
  const queue = (path = '') => join(scratch, 'page', 'queue', path)

  beforeEach(async () => {
    await file(content('approved/2026-12-28-seed-round/copy.json'), JSON.stringify({ name: 'Seed round', formats: ['reel'] }))
    await file(content('approved/2026-12-28-lost/copy.json'), JSON.stringify({ name: 'Lost', formats: ['reel'] }))
    const item = (id: string, cf: string) => ({
      id,
      kind: 'reel',
      at: '2026-12-28T18:30:00+01:00',
      name: id,
      cf,
      caption: 'A caption.',
      files: [`https://media.example.org/${'a'.repeat(32)}/${id}.mp4`],
      keys: [`${'a'.repeat(32)}/${id}.mp4`],
    })
    await file(
      queue('manifest.json'),
      JSON.stringify({ version: 1, items: [item('2026-12-28-seed-round-reel', 'approved/2026-12-28-seed-round'), item('2026-12-28-lost-reel', 'approved/2026-12-28-lost')] }),
    )
    await file(ideas(SEED), idea('Copione', SEED_SCRIPT, ['reelforge: seed-round']))
    await file(ideas(LOST), idea('Copione', `${REELS}/Reel - Copione - Lost`, ['reelforge: lost']))
    const calendar = createProfileCalendar({ project: { contentDir: content() }, queue: { dir: queue() }, today: () => TODAY }).forDisplay
    // Studio wraps the profile's calendar itself, with the profile's Idea Lake paths.
    await start(PATHS(), { loadCalendar: calendar })
  })

  it('moves the script note of an idea whose post is queued, and leaves and reports one whose script note is missing', async () => {
    const response = await fetch(`${url}/api/calendar`)
    const data = await response.json()

    expect(await readdir(vault('Spati/Reel/Programmati'))).toEqual(['Reel - Programmato - Seed round.md'])
    expect(await onDisk(ideas(SEED))).toContain('copione: "[[Spati/Reel/Programmati/Reel - Programmato - Seed round]]"')
    expect(await onDisk(ideas(SEED))).toContain('stato: Programmato')
    expect(await onDisk(vault(RUNNING_ORDER))).toContain('1. [[Spati/Reel/Programmati/Reel - Programmato - Seed round]]')

    expect(await onDisk(ideas(LOST))).toContain('stato: Copione')
    expect(data.attention).toContainEqual({
      kind: 'idea-stage',
      path: LOST,
      message: `its post "Lost" is Queued, but the idea cannot move to Scheduled: The script note "${REELS}/Reel - Copione - Lost" that copione links is not in the vault: restore it or fix copione. Nothing was changed.`,
    })
  })
})
