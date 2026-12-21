import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { withReadiness } from '../server/publishing/attention'
import { readProjectCalendar } from '../server/publishing/project'
import { parsePublication } from '../server/publishing/publication'
import { createScheduler, type Scheduler } from '../server/publishing/scheduling'
import { localQueueStore } from '../server/publishing/scheduling/localStore'
import { needsSymlinks } from './symlinks'

let root: string
let contentDir: string
let queueDir: string
let scheduler: Scheduler

const itemId = '2027-03-05-harbour-lights-carousel'
const permalink = 'https://www.instagram.com/p/EXAMPLE1/'

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

/** Every file under a folder, by its relative path, with a hash of its bytes. */
async function snapshot(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    files[relative(dir, path).split(sep).join('/')] = createHash('sha256').update(await readFile(path)).digest('hex')
  }
  return files
}

/** A manifest item as Studio queues it. */
const queued = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  kind: 'post',
  at: '2027-03-05T18:30:00+01:00',
  name: 'Harbour lights',
  cf: 'approved/2027-03-05-harbour-lights',
  caption: 'Harbour lights at dusk.',
  files: ['file:///queue/a/harbour-lights-post-1.jpg', 'file:///queue/a/harbour-lights-post-2.jpg'],
  keys: [`${'a'.repeat(32)}/harbour-lights-post-1.jpg`, `${'a'.repeat(32)}/harbour-lights-post-2.jpg`],
  ...fields,
})

async function writeQueue(items: unknown[], outcomes: Record<string, unknown>) {
  await write(join(queueDir, 'manifest.json'), `${JSON.stringify({ version: 1, items }, null, 2)}\n`)
  await write(join(queueDir, 'published.json'), JSON.stringify({ version: 1, items: outcomes }))
}

function makeScheduler(account: string | null = 'example.page', states?: { drafts: string; approved: string; published: string }) {
  const project = { contentDir }
  return createScheduler({
    store: localQueueStore(queueDir),
    loadCalendar: withReadiness(() => readProjectCalendar(project), project),
    files: { contentDir, ...(states && { states }) },
    config: { times: [], spacingMinutes: 120, ...(account !== null && { account }) },
    now: () => new Date('2027-03-06T10:00:00Z'),
  })
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-record-'))
  contentDir = join(root, 'content')
  queueDir = join(root, 'queue')
  await write(
    join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'),
    JSON.stringify({ name: 'Harbour lights', formats: ['reel', 'carousel'] }),
  )
  await write(join(contentDir, 'approved/2027-03-05-harbour-lights/notes.md'), 'kept with the post')
  await writeQueue([queued(itemId)], { [itemId]: { media: '17900000000000001', permalink } })
  scheduler = makeScheduler()
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const publication = { url: permalink, date: '2027-03-05', account: 'example.page', formats: ['carousel'] }

describe('previewing the record of a published item', () => {
  it('shows the publication.json it would write and the move to published, and changes no file', async () => {
    const before = await snapshot(root)

    const outcome = await scheduler.previewRecord(itemId)

    expect(outcome).toEqual({
      status: 'planned',
      publication,
      changes: [
        'Write approved/2027-03-05-harbour-lights/publication.json',
        'Move approved/2027-03-05-harbour-lights to published/2027-03-05-harbour-lights',
      ],
    })
    expect(await snapshot(root)).toEqual(before)
  })

  it('resolves a dated delivery alias to the unique approved undated post', async () => {
    await rm(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await write(join(contentDir, 'approved/harbour-lights/copy.json'), '{}')
    await writeQueue([queued(itemId, { cf: 'programmati/2027-03-05-harbour-lights' })], {
      [itemId]: { media: '17900000000000001', permalink },
    })
    const before = await snapshot(root)

    expect(await scheduler.previewRecord(itemId)).toEqual({
      status: 'planned', publication,
      changes: ['Write approved/harbour-lights/publication.json', 'Move approved/harbour-lights to published/harbour-lights'],
    })
    expect(await snapshot(root)).toEqual(before)
  })

  it('resolves a dated alias with custom project state names without changing files', async () => {
    await rm(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await write(join(contentDir, 'ready/harbour-lights/copy.json'), '{}')
    await writeQueue([queued(itemId, { cf: 'delivery/2027-03-05-harbour-lights' })], {
      [itemId]: { media: '17900000000000001', permalink },
    })
    scheduler = makeScheduler('example.page', { drafts: 'ideas', approved: 'ready', published: 'done' })
    const before = await snapshot(root)

    expect(await scheduler.previewRecord(itemId)).toEqual({
      status: 'planned', publication,
      changes: ['Write ready/harbour-lights/publication.json', 'Move ready/harbour-lights to done/harbour-lights'],
    })
    expect(await snapshot(root)).toEqual(before)
  })
})

describe('recording a published item', () => {
  it('records a Reel under its original undated ID and leaves it unchanged on retry', async () => {
    await rm(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await write(join(contentDir, 'approved/harbour-lights/copy.json'), '{}')
    const reelId = '2027-03-05-harbour-lights-reel'
    const reelPublication = { ...publication, formats: ['reel'], url: 'https://www.instagram.com/reel/EXAMPLE1/' }
    await writeQueue([queued(reelId, {
      kind: 'reel', cf: 'programmati/2027-03-05-harbour-lights',
      files: ['file:///queue/a/harbour-lights-reel.mp4'], keys: [`${'a'.repeat(32)}/harbour-lights-reel.mp4`],
    })], {
      [reelId]: { media: '17900000000000001', permalink: reelPublication.url },
    })

    expect(await scheduler.record(reelId)).toMatchObject({ status: 'recorded', publication: reelPublication })
    expect(await readFile(join(contentDir, 'published/harbour-lights/publication.json'), 'utf8'))
      .toBe(`${JSON.stringify(reelPublication, null, 2)}\n`)
    const before = await snapshot(root)
    expect(await scheduler.previewRecord(reelId)).toEqual({ status: 'planned', publication: reelPublication, changes: [] })
    expect(await scheduler.record(reelId)).toEqual({ status: 'recorded', publication: reelPublication, changes: [] })
    expect(await snapshot(root)).toEqual(before)
  })

  it('writes publication.json as the contract says and moves the post folder to published, every file kept', async () => {
    const outcome = await scheduler.record(itemId)

    expect(outcome).toMatchObject({ status: 'recorded', publication })
    const folder = join(contentDir, 'published/2027-03-05-harbour-lights')
    const text = await readFile(join(folder, 'publication.json'), 'utf8')
    // The bytes ReelForge writes: two-space indent, a final newline.
    expect(text).toBe(`${JSON.stringify(publication, null, 2)}\n`)
    expect(parsePublication(JSON.parse(text))).toEqual({ ok: true, publication })
    expect(Object.keys(await snapshot(contentDir)).sort()).toEqual([
      'published/2027-03-05-harbour-lights/copy.json',
      'published/2027-03-05-harbour-lights/notes.md',
      'published/2027-03-05-harbour-lights/publication.json',
    ])
  })

  it('does nothing the second time', async () => {
    await scheduler.record(itemId)
    const before = await snapshot(root)

    expect(await scheduler.previewRecord(itemId)).toEqual({ status: 'planned', publication, changes: [] })
    expect(await scheduler.record(itemId)).toEqual({ status: 'recorded', publication, changes: [] })
    expect(await snapshot(root)).toEqual(before)
  })

  it('dates the publication by the round that published it, read in the offset of the item', async () => {
    await write(
      join(queueDir, 'reports/2027-03-05T23_15_00.000Z.json'),
      JSON.stringify({ version: 1, at: '2027-03-05T23:15:00.000Z', published: [{ id: itemId, media: '17900000000000001' }], already: [], postponed: [], failed: [] }),
    )
    await write(
      join(queueDir, 'reports/2027-03-05T17_30_00.000Z.json'),
      JSON.stringify({ version: 1, at: '2027-03-05T17:30:00.000Z', published: [], already: [], postponed: [{ id: itemId, reason: 'limit' }], failed: [] }),
    )

    const outcome = await scheduler.previewRecord(itemId)

    // 23:15 UTC is 00:15 the next day at +01:00.
    expect(outcome).toMatchObject({ status: 'planned', publication: { date: '2027-03-06' } })
  })

  it('canonicalizes a /reels/ permalink to /reel/ and records the reel format', async () => {
    const reelId = '2027-03-05-harbour-lights-reel'
    await writeQueue(
      [queued(reelId, { kind: 'reel', files: ['file:///queue/b/harbour-lights-reel.mp4'], keys: [`${'b'.repeat(32)}/harbour-lights-reel.mp4`] })],
      { [reelId]: { media: '17900000000000002', permalink: 'https://www.instagram.com/reels/EXAMPLE_2/' } },
    )

    expect(await scheduler.previewRecord(reelId)).toMatchObject({
      status: 'planned',
      publication: { url: 'https://www.instagram.com/reel/EXAMPLE_2/', formats: ['reel'] },
    })
  })

  it('writes in place, without a move, for a post already in published', async () => {
    await rm(join(contentDir, 'approved'), { recursive: true })
    await write(join(contentDir, 'published/2027-03-05-harbour-lights/copy.json'), JSON.stringify({ name: 'Harbour lights' }))

    expect(await scheduler.record(itemId)).toEqual({
      status: 'recorded',
      publication,
      changes: ['Write published/2027-03-05-harbour-lights/publication.json'],
    })
  })
})

describe('the record is refused, and nothing changes,', () => {
  async function refused(id: string) {
    const before = await snapshot(root)
    const outcome = await scheduler.record(id)
    expect(outcome.status).toBe('refused')
    expect(await snapshot(root)).toEqual(before)
    return outcome.status === 'refused' ? outcome.problems : []
  }

  it('for an item without an outcome, or not in the queue', async () => {
    await writeQueue([queued(itemId)], {})
    expect(await refused(itemId)).toEqual([`Item ${itemId} has no publication outcome yet.`])
    expect(await refused('nope')).toEqual(['No queued item nope.'])
  })

  it('for an outcome without a permalink', async () => {
    await writeQueue([queued(itemId)], { [itemId]: { media: '17900000000000001' } })
    expect(await refused(itemId)).toEqual([`The outcome of item ${itemId} has no Instagram permalink.`])
  })

  it('without an account', async () => {
    scheduler = makeScheduler(null)
    expect(await refused(itemId)).toEqual(['Set STUDIO_INSTAGRAM_ACCOUNT, the account publication.json records.'])
  })

  it('for an item without a post folder, or whose post is in no state or in more than one', async () => {
    await writeQueue([queued(itemId, { cf: null })], { [itemId]: { media: '1', permalink } })
    expect(await refused(itemId)).toEqual([`Item ${itemId} names no post folder.`])

    await writeQueue([queued(itemId, { cf: 'approved/2027-03-05-lost' })], { [itemId]: { media: '1', permalink } })
    expect(await refused(itemId)).toEqual(['Post 2027-03-05-lost is in no state of the content folder.'])

    await writeQueue([queued(itemId)], { [itemId]: { media: '1', permalink } })
    await write(join(contentDir, 'drafts/2027-03-05-harbour-lights/copy.json'), '{}')
    expect(await refused(itemId)).toEqual(['Post 2027-03-05-harbour-lights is in more than one state (drafts, approved): keep a single folder.'])
  })

  it('refuses an ambiguous external alias without choosing either state', async () => {
    await rm(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await write(join(contentDir, 'approved/harbour-lights/copy.json'), '{}')
    await write(join(contentDir, 'drafts/harbour-lights/copy.json'), '{}')
    await writeQueue([queued(itemId, { cf: 'programmati/2027-03-05-harbour-lights' })], {
      [itemId]: { media: '1', permalink },
    })
    expect(await refused(itemId)).toEqual([
      'Post harbour-lights is in more than one state (drafts, approved): keep a single folder.',
    ])
  })

  it('refuses an external alias when its dated folder and undated ID both exist', async () => {
    await rm(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await write(join(contentDir, 'approved/harbour-lights/copy.json'), '{}')
    await write(join(contentDir, 'drafts/2027-03-05-harbour-lights/copy.json'), '{}')
    await writeQueue([queued(itemId, { cf: 'programmati/2027-03-05-harbour-lights' })], {
      [itemId]: { media: '1', permalink },
    })
    const before = await snapshot(root)

    expect(await scheduler.previewRecord(itemId)).toMatchObject({ status: 'refused' })
    const outcome = await scheduler.record(itemId)
    expect(outcome).toMatchObject({ status: 'refused' })
    expect(await snapshot(root)).toEqual(before)
  })

  it('does not resolve a dated alias to a different dated post or strip a missing native identity', async () => {
    await rm(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await write(join(contentDir, 'approved/2027-03-06-harbour-lights/copy.json'), '{}')
    await writeQueue([queued(itemId, { cf: 'programmati/2027-03-05-harbour-lights' })], {
      [itemId]: { media: '1', permalink },
    })
    expect(await refused(itemId)).toEqual(['Post 2027-03-05-harbour-lights is in no state of the content folder.'])

    await write(join(contentDir, 'approved/harbour-lights/copy.json'), '{}')
    await writeQueue([queued(itemId, { cf: 'approved/2027-03-05-harbour-lights' })], {
      [itemId]: { media: '1', permalink },
    })
    expect(await refused(itemId)).toEqual(['Post 2027-03-05-harbour-lights is in no state of the content folder.'])
  })

  it('does not publish an undated draft through an external alias', async () => {
    await rm(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await write(join(contentDir, 'drafts/harbour-lights/copy.json'), '{}')
    await writeQueue([queued(itemId, { cf: 'programmati/2027-03-05-harbour-lights' })], {
      [itemId]: { media: '1', permalink },
    })
    expect(await refused(itemId)).toEqual(['Post harbour-lights is still a draft: approve it before recording a publication from the queue.'])
  })

  it('does not infer an alias from a bare name or strip a nested date prefix', async () => {
    await rm(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await write(join(contentDir, 'approved/harbour-lights/copy.json'), '{}')
    await writeQueue([queued(itemId, { cf: '2027-03-05-harbour-lights' })], {
      [itemId]: { media: '1', permalink },
    })
    expect(await refused(itemId)).toEqual(['Post 2027-03-05-harbour-lights is in no state of the content folder.'])

    await write(join(contentDir, 'approved/2027-03-04-harbour-lights/copy.json'), '{}')
    await writeQueue([queued(itemId, { cf: 'programmati/2027-03-05-2027-03-04-harbour-lights' })], {
      [itemId]: { media: '1', permalink },
    })
    expect(await refused(itemId)).toEqual([
      'Post 2027-03-05-2027-03-04-harbour-lights is in no state of the content folder.',
    ])
  })

  it('when the post is already recorded with other data', async () => {
    await write(
      join(contentDir, 'approved/2027-03-05-harbour-lights/publication.json'),
      JSON.stringify({ ...publication, url: 'https://www.instagram.com/p/OTHER/' }),
    )
    expect(await refused(itemId)).toEqual([
      'Post 2027-03-05-harbour-lights is already recorded as https://www.instagram.com/p/OTHER/ on 2027-03-05: publication.json is kept unchanged.',
    ])
  })

  it('when another published post already records the permalink', async () => {
    await write(join(contentDir, 'published/2027-03-01-old-mill/publication.json'), JSON.stringify({ ...publication, date: '2027-03-01' }))
    expect(await refused(itemId)).toEqual([`${permalink} is already recorded for 2027-03-01-old-mill.`])
  })

  it('when the post folder is a link to a folder outside the content folder', async (context) => {
    needsSymlinks(context)
    const outside = join(root, 'elsewhere/2027-03-05-harbour-lights')
    await write(join(outside, 'copy.json'), '{}')
    await rm(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await symlink(outside, join(contentDir, 'approved/2027-03-05-harbour-lights'), 'dir')
    expect(await refused(itemId)).toEqual(['Post 2027-03-05-harbour-lights is outside the content folder.'])
  })
})
