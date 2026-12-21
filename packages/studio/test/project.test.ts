import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readProjectCalendar } from '../server/publishing/project'
import { exampleContentDir, readContract } from './contract'
import { calendarId } from '../shared/postIdentity'

let scratch: string
let content: string

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-project-'))
  content = join(scratch, 'content')
  await cp(exampleContentDir, content, { recursive: true })
})

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true })
})

const examplePublished = {
  id: calendarId('published/2026-12-20-example-image', 'image'),
  cf: 'published/2026-12-20-example-image',
  name: 'Example image',
  kind: 'image',
  date: '2026-12-20',
  state: 'published',
  dateSource: 'publication',
  permalink: 'https://www.instagram.com/p/EXAMPLE1/',
}

const exampleApproved = {
  id: calendarId('approved/2026-12-22-example-reel', 'reel'),
  cf: 'approved/2026-12-22-example-reel',
  name: 'Example reel',
  kind: 'reel',
  date: '2026-12-22',
  state: 'planned',
  dateSource: 'folder',
}

const exampleDraft = {
  id: calendarId('drafts/2026-12-23-example-carousel', 'carousel'),
  cf: 'drafts/2026-12-23-example-carousel',
  name: 'Example carousel',
  kind: 'carousel',
  date: '2026-12-23',
  state: 'planned',
  dateSource: 'folder',
}

const exampleCalendar = { posts: [examplePublished, exampleApproved, exampleDraft], problems: [] }

describe('readProjectCalendar', () => {
  it('places the recorded post on its publication date and the dated drafts and approved posts on their prefix', async () => {
    // The undated draft has no date, and the post moved to published by hand has no
    // publication.json: neither is shown.
    const calendar = await readProjectCalendar({ contentDir: exampleContentDir })

    expect(calendar).toEqual(exampleCalendar)
  })

  it('gives a dated draft one content per format of its copy.json', async () => {
    const post = join(content, 'drafts', '2026-12-24-example-both')
    await mkdir(post)
    await writeFile(join(post, 'copy.json'), JSON.stringify({ name: 'Both', formats: ['carousel', 'reel'] }))

    const calendar = await readProjectCalendar({ contentDir: content })

    expect(calendar.posts.filter((p) => p.cf === 'drafts/2026-12-24-example-both').map((p) => [p.id, p.date])).toEqual([
      [calendarId('drafts/2026-12-24-example-both', 'carousel'), '2026-12-24'],
      [calendarId('drafts/2026-12-24-example-both', 'reel'), '2026-12-24'],
    ])
  })

  it('reports a folder with a malformed date prefix instead of guessing a date', async () => {
    await mkdir(join(content, 'drafts', '2026-13-40-x'))
    await writeFile(join(content, 'drafts', '2026-13-40-x', 'copy.json'), JSON.stringify({ name: 'X', formats: ['reel'] }))

    const calendar = await readProjectCalendar({ contentDir: content })

    expect(calendar.posts.map((p) => p.cf)).not.toContain('drafts/2026-13-40-x')
    expect(calendar.problems).toEqual([{ source: 'project', path: 'drafts/2026-13-40-x', message: '2026-13-40 is not a valid date' }])
  })

  it('reports a dated draft whose copy.json names no format instead of guessing one', async () => {
    await mkdir(join(content, 'approved', '2026-12-24-no-format'))
    await writeFile(join(content, 'approved', '2026-12-24-no-format', 'copy.json'), JSON.stringify({ name: 'No format' }))

    const calendar = await readProjectCalendar({ contentDir: content })

    expect(calendar.posts.map((p) => p.cf)).not.toContain('approved/2026-12-24-no-format')
    expect(calendar.problems).toEqual([
      { source: 'project', path: 'approved/2026-12-24-no-format', message: 'copy.json has no formats: the format is not guessed' },
    ])
  })

  it('never reads handoff.json or delivery.json as a date source', async () => {
    const layout = readContract<{ not_date_sources: string[] }>('layout.json')
    expect(layout.not_date_sources).toEqual(['handoff.json', 'delivery.json'])
    const dated = JSON.stringify({ date: '2026-12-24', at: '2026-12-24T10:00:00Z' })
    for (const post of ['drafts/example-undated', 'published/2026-12-19-example-by-hand']) {
      for (const file of layout.not_date_sources) {
        await writeFile(join(content, post, file), dated)
        await mkdir(join(content, post, 'renders'), { recursive: true })
        await writeFile(join(content, post, 'renders', file), dated)
      }
    }

    const calendar = await readProjectCalendar({ contentDir: content })

    expect(calendar).toEqual(exampleCalendar)
  })

  it('gives one content per published format', async () => {
    const post = join(content, 'published', '2026-12-16-example-both')
    await mkdir(post)
    await writeFile(join(post, 'copy.json'), JSON.stringify({ name: 'Both' }))
    await writeFile(join(post, 'publication.json'), JSON.stringify(readContract('publications.json').valid[2]))

    const calendar = await readProjectCalendar({ contentDir: content })

    expect(calendar.posts.filter((p) => p.cf === 'published/2026-12-16-example-both')).toEqual([
      { id: calendarId('published/2026-12-16-example-both', 'carousel'), cf: 'published/2026-12-16-example-both', name: 'Both', kind: 'carousel', date: '2026-12-16', state: 'published', dateSource: 'publication', permalink: 'https://www.instagram.com/p/EXAMPLE-3/' },
      { id: calendarId('published/2026-12-16-example-both', 'reel'), cf: 'published/2026-12-16-example-both', name: 'Both', kind: 'reel', date: '2026-12-16', state: 'published', dateSource: 'publication', permalink: 'https://www.instagram.com/p/EXAMPLE-3/' },
    ])
  })

  it('does not show a post whose publication.json breaks the contract', async () => {
    const invalid = readContract('publications.json').invalid[2].record
    await writeFile(join(content, 'published', '2026-12-20-example-image', 'publication.json'), JSON.stringify(invalid))

    expect((await readProjectCalendar({ contentDir: content })).posts).toEqual([exampleApproved, exampleDraft])
  })

  it('reads the published state from a renamed state folder', async () => {
    await rename(join(content, 'published'), join(content, 'pubblicati'))

    await rename(join(content, 'drafts'), join(content, 'bozze'))

    const calendar = await readProjectCalendar({ contentDir: content, states: { published: 'pubblicati', drafts: 'bozze' } })

    expect(calendar.posts.map((p) => [p.cf, p.date])).toEqual([
      ['pubblicati/2026-12-20-example-image', '2026-12-20'],
      ['approved/2026-12-22-example-reel', '2026-12-22'],
      ['bozze/2026-12-23-example-carousel', '2026-12-23'],
    ])
  })

  it('returns an empty calendar when the state folders do not exist yet', async () => {
    for (const state of ['drafts', 'approved', 'published']) await rm(join(content, state), { recursive: true })

    expect(await readProjectCalendar({ contentDir: content })).toEqual({ posts: [], problems: [] })
  })

  it('fails when the content folder does not exist', async () => {
    await expect(readProjectCalendar({ contentDir: join(scratch, 'missing') })).rejects.toThrow(/content folder not found/)
  })
})
