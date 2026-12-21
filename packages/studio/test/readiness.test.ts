import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CalendarPost } from '../shared/calendar'
import { withReadiness } from '../server/publishing/attention/readiness'
import { calendarId } from '../shared/postIdentity'

let scratch: string
beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-readiness-'))
})
afterEach(async () => {
  await rm(scratch, { recursive: true, force: true })
})

const planned = (cf: string, date: string): CalendarPost => ({
  id: calendarId(cf, 'reel'), cf, name: cf, kind: 'reel', date, state: 'planned', dateSource: 'folder',
})

describe('withReadiness', () => {
  it('gives a scheduled post the state of its content post: draft, approved or published', async () => {
    for (const folder of ['drafts/foggy-idea', 'approved/solid-idea', 'done/old-idea', 'drafts/2026-12-25-own-date']) {
      await mkdir(join(scratch, folder), { recursive: true })
    }
    const posts = [
      planned('next/2026-12-21-foggy-idea', '2026-12-21'),
      planned('next/2026-12-22-solid-idea', '2026-12-22'),
      planned('next/2026-12-23-old-idea', '2026-12-23'),
      planned('next/2026-12-24-no-content', '2026-12-24'),
      planned('drafts/2026-12-25-own-date', '2026-12-25'),
    ]
    const load = withReadiness(async () => ({ posts }), { contentDir: scratch, states: { published: 'done' } })
    const { posts: read } = await load()
    expect(read.map((post) => [post.cf, post.state, post.readiness])).toEqual([
      ['next/2026-12-21-foggy-idea', 'planned', 'draft'],
      ['next/2026-12-22-solid-idea', 'planned', 'approved'],
      ['next/2026-12-23-old-idea', 'planned', 'published'],
      ['next/2026-12-24-no-content', 'planned', undefined],
      ['drafts/2026-12-25-own-date', 'planned', 'draft'],
    ])
  })

  it('finds the content post through the folders of alsoIn', async () => {
    await mkdir(join(scratch, 'approved', 'merged-idea'), { recursive: true })
    const post: CalendarPost = {
      ...planned('', '2026-12-21'), state: 'queued', dateSource: 'queue',
      alsoIn: [{ dateSource: 'folder', cf: 'next/2026-12-21-merged-idea' }],
    }
    const { posts } = await withReadiness(async () => ({ posts: [post] }), { contentDir: scratch })()
    expect(posts[0].readiness).toBe('approved')
  })
})
