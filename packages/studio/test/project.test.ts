import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readProjectCalendar } from '../server/project'
import { exampleContentDir, readContract } from './contract'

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
  id: 'published/2026-12-20-example-image#image',
  cf: 'published/2026-12-20-example-image',
  name: 'Example image',
  kind: 'image',
  date: '2026-12-20',
  state: 'published',
  dateSource: 'publication',
  permalink: 'https://www.instagram.com/p/EXAMPLE1/',
}

describe('readProjectCalendar', () => {
  it('places the recorded example post on its publication date and nothing else', async () => {
    // The other example posts have no publication.json: a draft and an approved post with a
    // YYYY-MM-DD prefix, a draft without one, and a post moved to published by hand.
    const calendar = await readProjectCalendar({ contentDir: exampleContentDir })

    expect(calendar).toEqual({ posts: [examplePublished] })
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

    expect(calendar).toEqual({ posts: [examplePublished] })
  })

  it('gives one content per published format', async () => {
    const post = join(content, 'published', '2026-12-16-example-both')
    await mkdir(post)
    await writeFile(join(post, 'copy.json'), JSON.stringify({ name: 'Both' }))
    await writeFile(join(post, 'publication.json'), JSON.stringify(readContract('publications.json').valid[2]))

    const calendar = await readProjectCalendar({ contentDir: content })

    expect(calendar.posts.filter((p) => p.cf === 'published/2026-12-16-example-both')).toEqual([
      { id: 'published/2026-12-16-example-both#carousel', cf: 'published/2026-12-16-example-both', name: 'Both', kind: 'carousel', date: '2026-12-16', state: 'published', dateSource: 'publication', permalink: 'https://www.instagram.com/p/EXAMPLE-3/' },
      { id: 'published/2026-12-16-example-both#reel', cf: 'published/2026-12-16-example-both', name: 'Both', kind: 'reel', date: '2026-12-16', state: 'published', dateSource: 'publication', permalink: 'https://www.instagram.com/p/EXAMPLE-3/' },
    ])
  })

  it('does not show a post whose publication.json breaks the contract', async () => {
    const invalid = readContract('publications.json').invalid[2].record
    await writeFile(join(content, 'published', '2026-12-20-example-image', 'publication.json'), JSON.stringify(invalid))

    expect(await readProjectCalendar({ contentDir: content })).toEqual({ posts: [] })
  })

  it('reads the published state from a renamed state folder', async () => {
    await rename(join(content, 'published'), join(content, 'pubblicati'))

    const calendar = await readProjectCalendar({ contentDir: content, states: { published: 'pubblicati' } })

    expect(calendar.posts.map((p) => [p.cf, p.date])).toEqual([['pubblicati/2026-12-20-example-image', '2026-12-20']])
  })

  it('returns an empty calendar when the published folder does not exist yet', async () => {
    await rm(join(content, 'published'), { recursive: true })

    expect(await readProjectCalendar({ contentDir: content })).toEqual({ posts: [] })
  })

  it('fails when the content folder does not exist', async () => {
    await expect(readProjectCalendar({ contentDir: join(scratch, 'missing') })).rejects.toThrow(/content folder not found/)
  })
})
