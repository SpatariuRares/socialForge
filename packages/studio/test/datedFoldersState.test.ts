import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { datedFoldersFromEnv } from '../server/publishing/config'
import { readDatedFolders } from '../server/publishing/sources/datedFolders'

describe('STUDIO_DATED_FOLDERS with a state', () => {
  it('reads <format>:<state>=<folder>, and keeps the planned default for <format>=<folder>', () => {
    expect(
      datedFoldersFromEnv(
        { STUDIO_DATED_FOLDERS: 'carousel:published=out/carousels/done, carousel=out/carousels/next, reel:planned=out/reels/next' },
        '/work',
      ),
    ).toEqual([
      { label: 'done', dir: resolve('/work', 'out/carousels/done'), kind: 'carousel', state: 'published' },
      { label: 'carousels/next', dir: resolve('/work', 'out/carousels/next'), kind: 'carousel' },
      { label: 'reels/next', dir: resolve('/work', 'out/reels/next'), kind: 'reel', state: 'planned' },
    ])
  })

  it('refuses an unknown state', () => {
    expect(() => datedFoldersFromEnv({ STUDIO_DATED_FOLDERS: 'reel:queued=out/x' }, '/work')).toThrow(
      'STUDIO_DATED_FOLDERS: "reel:queued=out/x" has an unknown state "queued": use planned or published',
    )
  })
})

describe('readDatedFolders with a published folder', () => {
  let scratch: string
  beforeEach(async () => {
    scratch = await mkdtemp(join(tmpdir(), 'studio-dated-state-'))
  })
  afterEach(async () => {
    await rm(scratch, { recursive: true, force: true })
  })

  it('shows the posts of a published folder as published on their prefix date', async () => {
    await mkdir(join(scratch, 'done', '2026-12-18-old-news'), { recursive: true })
    await mkdir(join(scratch, 'next', '2026-12-21-new-news'), { recursive: true })
    const { posts } = await readDatedFolders([
      { label: 'done', dir: join(scratch, 'done'), kind: 'carousel', state: 'published' },
      { label: 'next', dir: join(scratch, 'next'), kind: 'carousel' },
    ])
    expect(posts.map((post) => [post.cf, post.date, post.state, post.dateSource])).toEqual([
      ['done/2026-12-18-old-news', '2026-12-18', 'published', 'folder'],
      ['next/2026-12-21-new-news', '2026-12-21', 'planned', 'folder'],
    ])
  })
})
