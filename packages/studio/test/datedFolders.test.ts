import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readDatedFolders } from '../server/publishing/sources/datedFolders'
import { calendarId } from '../shared/postIdentity'

let scratch: string

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-dated-'))
})

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true })
})

async function folder(...parts: string[]): Promise<string> {
  const path = join(scratch, ...parts)
  await mkdir(path, { recursive: true })
  return path
}

describe('readDatedFolders', () => {
  it('places each scheduled folder on the date of its name prefix', async () => {
    const reels = await folder('out', 'reels', 'scheduled')
    await folder('out', 'reels', 'scheduled', '2026-12-22-morning-tips')
    await folder('out', 'reels', 'scheduled', '2027-01-03-new-year')

    const calendar = await readDatedFolders([{ label: 'out/reels/scheduled', dir: reels, kind: 'reel' }])

    expect(calendar).toEqual({
      posts: [
        {
          id: calendarId('out/reels/scheduled/2026-12-22-morning-tips', 'reel'),
          cf: 'out/reels/scheduled/2026-12-22-morning-tips',
          name: 'morning-tips',
          kind: 'reel',
          date: '2026-12-22',
          state: 'planned',
          dateSource: 'folder',
        },
        {
          id: calendarId('out/reels/scheduled/2027-01-03-new-year', 'reel'),
          cf: 'out/reels/scheduled/2027-01-03-new-year',
          name: 'new-year',
          kind: 'reel',
          date: '2027-01-03',
          state: 'planned',
          dateSource: 'folder',
        },
      ],
      problems: [],
    })
  })

  it('reports a name with a malformed date prefix instead of guessing a date', async () => {
    const dir = await folder('scheduled')
    for (const name of ['2026-13-40-x', '2026-1-5-x', '2026-02-30-leap', 'notes', '2026-12-24-good']) {
      await folder('scheduled', name)
    }

    const calendar = await readDatedFolders([{ label: 'scheduled', dir, kind: 'carousel' }])

    expect(calendar.posts.map((post) => post.cf)).toEqual(['scheduled/2026-12-24-good'])
    expect(calendar.problems).toEqual([
      { source: 'dated-folders', path: 'scheduled/2026-02-30-leap', message: '2026-02-30 is not a valid date' },
      { source: 'dated-folders', path: 'scheduled/2026-1-5-x', message: 'name does not start with a YYYY-MM-DD- date prefix' },
      { source: 'dated-folders', path: 'scheduled/2026-13-40-x', message: '2026-13-40 is not a valid date' },
      { source: 'dated-folders', path: 'scheduled/notes', message: 'name does not start with a YYYY-MM-DD- date prefix' },
    ])
  })

  it('reports a configured folder that does not exist', async () => {
    const calendar = await readDatedFolders([{ label: 'missing', dir: join(scratch, 'missing'), kind: 'reel' }])

    expect(calendar).toEqual({ posts: [], problems: [{ source: 'dated-folders', path: 'missing', message: 'folder not found' }] })
  })

  it('ignores files and hidden folders next to the post folders', async () => {
    const dir = await folder('scheduled')
    await folder('scheduled', '.cache')
    await writeFile(join(dir, 'README.txt'), 'not a post')

    expect(await readDatedFolders([{ label: 'scheduled', dir, kind: 'image' }])).toEqual({ posts: [], problems: [] })
  })
})
