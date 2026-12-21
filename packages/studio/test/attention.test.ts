import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CalendarPost } from '../shared/calendar'
import { withAttention } from '../server/publishing/attention'
import { needsSymlinks } from './symlinks'
import { calendarId } from '../shared/postIdentity'

const post = (cf: string, date: string, extra: Partial<CalendarPost> = {}): CalendarPost => ({
  id: calendarId(cf, 'carousel'), cf, name: cf, kind: 'carousel', date, state: 'planned', dateSource: 'folder', ...extra,
})
const today = () => '2026-12-19'

describe('withAttention: overdue posts', () => {
  it('flags a post dated before today that no source published', async () => {
    const posts = [
      post('next/2026-12-18-forgotten', '2026-12-18'),
      post('queue/2026-12-17-queued', '2026-12-17', { state: 'queued', dateSource: 'queue' }),
      post('published/recorded', '2026-12-16', { state: 'published', dateSource: 'publication' }),
      post('done/2026-12-15-in-done-folder', '2026-12-15', { state: 'published' }),
      post('next/2026-12-19-today', '2026-12-19'),
    ]
    const data = await withAttention(async () => ({ posts }), { today })()
    expect(data.posts.map((entry) => [entry.cf, entry.overdue])).toEqual([
      ['next/2026-12-18-forgotten', true],
      ['queue/2026-12-17-queued', true],
      ['published/recorded', undefined],
      ['done/2026-12-15-in-done-folder', undefined],
      ['next/2026-12-19-today', undefined],
    ])
    expect(data.attention).toEqual([
      { kind: 'overdue', post: calendarId('queue/2026-12-17-queued', 'carousel'), date: '2026-12-17', message: 'dated 2026-12-17 and not published' },
      { kind: 'overdue', post: calendarId('next/2026-12-18-forgotten', 'carousel'), date: '2026-12-18', message: 'dated 2026-12-18 and not published' },
    ])
  })
})

describe('withAttention: overdue posts and published folders', () => {
  it('counts a post that a published dated folder also holds as published', async () => {
    const posts = [
      post('', '2026-12-17', { state: 'queued', dateSource: 'queue', alsoIn: [{ dateSource: 'folder', cf: 'done/2026-12-17-x' }] }),
    ]
    const data = await withAttention(async () => ({ posts }), { today, publishedFolders: ['done'] })()
    expect(data.posts[0].overdue).toBeUndefined()
    expect(data.attention).toEqual([])
  })
})

describe('withAttention: scheduled drafts', () => {
  it('flags a draft scheduled 3 days or less from today, not later and not past', async () => {
    const posts = [
      post('next/2026-12-19-today', '2026-12-19', { readiness: 'draft' }),
      post('next/2026-12-22-in-three', '2026-12-22', { readiness: 'draft' }),
      post('next/2026-12-23-in-four', '2026-12-23', { readiness: 'draft' }),
      post('next/2026-12-20-approved', '2026-12-20', { readiness: 'approved' }),
    ]
    const data = await withAttention(async () => ({ posts }), { today })()
    expect(data.posts.filter((entry) => entry.draftSoon).map((entry) => entry.cf)).toEqual([
      'next/2026-12-19-today',
      'next/2026-12-22-in-three',
    ])
    expect(data.attention).toEqual([
      { kind: 'draft-soon', post: calendarId('next/2026-12-19-today', 'carousel'), date: '2026-12-19', message: 'scheduled 2026-12-19 and still a draft' },
      { kind: 'draft-soon', post: calendarId('next/2026-12-22-in-three', 'carousel'), date: '2026-12-22', message: 'scheduled 2026-12-22 and still a draft' },
    ])
  })
})

describe('withAttention: published twins', () => {
  it('reports an approved post that a published dated folder holds', async () => {
    const posts = [
      post('done/2026-12-21-twin', '2026-12-21', { state: 'published', readiness: 'approved' }),
      post('next/2026-12-22-not-a-twin', '2026-12-22', { readiness: 'approved' }),
    ]
    const data = await withAttention(async () => ({ posts }), { today, publishedFolders: ['done'] })()
    expect(data.attention).toEqual([
      {
        kind: 'published-twin',
        post: calendarId('done/2026-12-21-twin', 'carousel'),
        date: '2026-12-21',
        path: 'done/2026-12-21-twin',
        message: 'in a published folder, but its content post is still approved',
      },
    ])
  })
})

describe('withAttention: broken links', () => {
  let scratch: string
  beforeEach(async () => {
    scratch = await mkdtemp(join(tmpdir(), 'studio-attention-'))
  })
  afterEach(async () => {
    await rm(scratch, { recursive: true, force: true })
  })

  it('reports symlinks that point nowhere, in a folder and one level down', async (context) => {
    needsSymlinks(context)
    await mkdir(join(scratch, 'renders', 'real-post'), { recursive: true })
    await symlink(join(scratch, 'renders', 'real-post'), join(scratch, 'renders', 'good-link'), 'dir')
    await symlink(join(scratch, 'renders', 'missing-post'), join(scratch, 'renders', 'dead-link'), 'dir')
    await mkdir(join(scratch, 'next', '2026-12-21-post'), { recursive: true })
    await symlink(join(scratch, 'nowhere.mp4'), join(scratch, 'next', '2026-12-21-post', 'video.mp4'))

    const data = await withAttention(async () => ({ posts: [] }), {
      today,
      linkFolders: [
        { label: 'renders', dir: join(scratch, 'renders') },
        { label: 'next', dir: join(scratch, 'next') },
        { label: 'absent', dir: join(scratch, 'absent') },
      ],
    })()
    expect(data.attention).toEqual([
      { kind: 'broken-link', path: 'renders/dead-link', message: 'symbolic link to a file or folder that does not exist' },
      { kind: 'broken-link', path: 'next/2026-12-21-post/video.mp4', message: 'symbolic link to a file or folder that does not exist' },
    ])
  })
})

describe('withAttention: queued items the publisher postponed or failed', () => {
  it('lists failed then postponed items, with their reason, before the other items', async () => {
    const posts = [
      post('a', '2026-12-20', { state: 'queued', dateSource: 'queue', lastRound: { status: 'postponed', reason: 'limit', at: '2026-12-19T09:00:00.000Z' } }),
      post('b', '2026-12-18', { state: 'queued', dateSource: 'queue', lastRound: { status: 'failed', error: '400: unsupported media', at: '2026-12-18T12:15:00.000Z' } }),
      post('c', '2026-12-21', { state: 'queued', dateSource: 'queue', lastRound: { status: 'postponed', reason: 'quiet-hours', at: '2026-12-19T09:00:00.000Z' } }),
      post('d', '2026-12-21', { state: 'queued', dateSource: 'queue' }),
    ]
    const data = await withAttention(async () => ({ posts }), { today })()
    expect(data.attention).toEqual([
      { kind: 'publish-failed', post: calendarId('b', 'carousel'), date: '2026-12-18', message: 'failed in the round of 2026-12-18T12:15:00.000Z: 400: unsupported media' },
      { kind: 'publish-postponed', post: calendarId('a', 'carousel'), date: '2026-12-20', message: 'postponed in the round of 2026-12-19T09:00:00.000Z: over the content publishing limit' },
      { kind: 'publish-postponed', post: calendarId('c', 'carousel'), date: '2026-12-21', message: 'postponed in the round of 2026-12-19T09:00:00.000Z: inside the quiet hours' },
      { kind: 'overdue', post: calendarId('b', 'carousel'), date: '2026-12-18', message: 'dated 2026-12-18 and not published' },
    ])
  })
})

describe('withAttention: a reel published by Meta but not on the profile', () => {
  it('names the remedy, removing its containers.json entry by hand', async () => {
    const error =
      'reel container 17900000000000001 has status PUBLISHED and the reel is not on the profile: kept, never published again; check it on Instagram'
    const posts = [post('r', '2026-12-20', { kind: 'reel', id: calendarId('r', 'reel'), state: 'queued', dateSource: 'queue', lastRound: { status: 'failed', error, reason: 'container-kept', at: '2026-12-19T09:00:00.000Z' } })]
    const data = await withAttention(async () => ({ posts }), { today })()
    expect(data.attention).toEqual([
      {
        kind: 'publish-failed',
        post: calendarId('r', 'reel'),
        date: '2026-12-20',
        message: `failed in the round of 2026-12-19T09:00:00.000Z: ${error}. It fails every round until its entry is removed by hand from containers.json in the private bucket: check the reel on Instagram first, then remove the entry so the next round creates a new container`,
      },
    ])
  })

  it('goes by the reason, never by the text of the error', async () => {
    const kept = 'the publisher rewrote this message'
    const lookalike =
      'reel container 17900000000000001 has status PUBLISHED and the reel is not on the profile: kept, never published again; check it on Instagram'
    const at = '2026-12-19T09:00:00.000Z'
    const posts = [
      post('a', '2026-12-20', { kind: 'reel', id: calendarId('a', 'reel'), state: 'queued', dateSource: 'queue', lastRound: { status: 'failed', error: kept, reason: 'container-kept', at } }),
      post('b', '2026-12-21', { kind: 'reel', id: calendarId('b', 'reel'), state: 'queued', dateSource: 'queue', lastRound: { status: 'failed', error: lookalike, at } }),
    ]
    const data = await withAttention(async () => ({ posts }), { today })()
    expect(data.attention?.map((item) => item.message)).toEqual([
      `failed in the round of ${at}: ${kept}. It fails every round until its entry is removed by hand from containers.json in the private bucket: check the reel on Instagram first, then remove the entry so the next round creates a new container`,
      `failed in the round of ${at}: ${lookalike}`,
    ])
  })
})
