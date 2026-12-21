import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readQueueCalendar } from '../server/publishing/sources/queue'
import { useQueueExample } from './queueContract'
import { queueCalendarId } from '../shared/postIdentity'

let queueDir: string

beforeEach(async () => {
  queueDir = await mkdtemp(join(tmpdir(), 'studio-queue-'))
})

afterEach(async () => {
  await rm(queueDir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('readQueueCalendar', () => {
  it('places each item of the contract manifest on the day and time of its `at`, not of its id or name', async () => {
    await useQueueExample('valid/manifest.json', queueDir, 'manifest.json')

    expect(await readQueueCalendar({ dir: queueDir })).toEqual({
      posts: [
        {
          id: queueCalendarId('2027-01-11-corner-bakery-reel'),
          cf: 'corner-bakery',
          name: '2027-01-11-corner-bakery',
          kind: 'reel',
          date: '2027-01-12',
          time: '12:30',
          state: 'queued',
          dateSource: 'queue',
          queueItem: '2027-01-11-corner-bakery-reel',
        },
        {
          id: queueCalendarId('2027-01-11-corner-bakery-post'),
          cf: 'corner-bakery',
          name: '2027-01-11-corner-bakery',
          kind: 'carousel',
          date: '2027-01-12',
          time: '18:30',
          state: 'queued',
          dateSource: 'queue',
          queueItem: '2027-01-11-corner-bakery-post',
        },
        {
          id: queueCalendarId('2027-01-13-river-ferry-post'),
          cf: '',
          name: '2027-01-13-river-ferry',
          kind: 'image',
          date: '2027-01-14',
          time: '09:15',
          state: 'queued',
          dateSource: 'queue',
          queueItem: '2027-01-13-river-ferry-post',
        },
      ],
    })
  })

  it('shows the items of the contract published.json as published, linked to their media id', async () => {
    await useQueueExample('valid/manifest.json', queueDir, 'manifest.json')
    await useQueueExample('valid/published.json', queueDir, 'published.json')

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => [p.id, p.state, p.published])).toEqual([
      [queueCalendarId('2027-01-11-corner-bakery-reel'), 'published', { media: '10000000000000001', permalink: 'https://www.instagram.com/reel/EXAMPLE1/' }],
      [queueCalendarId('2027-01-11-corner-bakery-post'), 'published', { media: '10000000000000002' }],
      [queueCalendarId('2027-01-13-river-ferry-post'), 'queued', undefined],
    ])
  })

  it('stops with a clear error on a manifest version it does not know', async () => {
    await useQueueExample('invalid/manifest-unknown-version.json', queueDir, 'manifest.json')

    await expect(readQueueCalendar({ dir: queueDir })).rejects.toThrow(
      'queue manifest.json: version 2 is not supported, Studio reads version 1',
    )
  })

  it('stops with a clear error on a manifest without a version', async () => {
    await useQueueExample('invalid/manifest-no-version.json', queueDir, 'manifest.json')

    await expect(readQueueCalendar({ dir: queueDir })).rejects.toThrow(
      'queue manifest.json: version null is not supported, Studio reads version 1',
    )
  })

  it('stops with a clear error when the manifest has no list of items', async () => {
    await useQueueExample('invalid/manifest-items-not-a-list.json', queueDir, 'manifest.json')

    await expect(readQueueCalendar({ dir: queueDir })).rejects.toThrow(/items is not a list/)
  })

  it('skips an invalid item with a warning and keeps the others', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await useQueueExample('invalid/manifest-invalid-items.json', queueDir, 'manifest.json')

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => p.id)).toEqual([queueCalendarId('valid-reel')])
    expect(warn).toHaveBeenCalledTimes(7)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no-offset'))
  })

  it('also reads the legacy published.json, a bare id map without a version', async () => {
    await useQueueExample('valid/manifest.json', queueDir, 'manifest.json')
    await useQueueExample('valid/published.legacy.json', queueDir, 'published.json')

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => [p.id, p.state, p.published])).toEqual([
      [queueCalendarId('2027-01-11-corner-bakery-reel'), 'published', { media: '10000000000000001', permalink: 'https://www.instagram.com/reel/EXAMPLE1/' }],
      [queueCalendarId('2027-01-11-corner-bakery-post'), 'published', { media: '10000000000000002' }],
      [queueCalendarId('2027-01-13-river-ferry-post'), 'queued', undefined],
    ])
  })

  it('keeps items queued with a warning when published.json has a version it does not know', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await useQueueExample('valid/manifest.json', queueDir, 'manifest.json')
    await useQueueExample('invalid/published-unknown-version.json', queueDir, 'published.json')

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => p.state)).toEqual(['queued', 'queued', 'queued'])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('published.json: version 2 is not supported, Studio reads version 1'))
  })

  it('keeps items queued with a warning when published.json cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await useQueueExample('valid/manifest.json', queueDir, 'manifest.json')
    await writeFile(join(queueDir, 'published.json'), '{ not json')

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => p.state)).toEqual(['queued', 'queued', 'queued'])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('published.json'))
  })

  it('ignores an outcome without a media id', async () => {
    await useQueueExample('valid/manifest.json', queueDir, 'manifest.json')
    await useQueueExample('invalid/published-no-media.json', queueDir, 'published.json')

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => [p.state, p.published])).toEqual([
      ['queued', undefined],
      ['queued', undefined],
      ['queued', undefined],
    ])
  })

  it('reads a queue folder with no manifest yet as an empty queue', async () => {
    await expect(readQueueCalendar({ dir: queueDir })).resolves.toEqual({ posts: [] })
  })

  it('still fails when the queue folder itself is missing', async () => {
    await expect(readQueueCalendar({ dir: join(queueDir, 'missing') })).rejects.toThrow(/queue folder not found/)
  })

  it('reads the round reports of the local folder: a failed item shows its error', async () => {
    await useQueueExample('valid/manifest.json', queueDir, 'manifest.json')
    await mkdir(join(queueDir, 'reports'))
    await writeFile(
      join(queueDir, 'reports', '2027-01-12T17_45_00.000Z.json'),
      JSON.stringify({
        version: 1,
        at: '2027-01-12T17:45:00.000Z',
        published: [],
        already: [],
        postponed: [{ id: '2027-01-11-corner-bakery-reel', reason: 'quiet-hours' }],
        failed: [{ id: '2027-01-13-river-ferry-post', error: 'the media URL answered 404' }],
      }),
    )

    const { posts } = await readQueueCalendar({ dir: queueDir }, { now: () => new Date('2027-01-12T18:00:00.000Z') })

    expect(posts.map((post) => post.lastRound)).toEqual([
      { status: 'postponed', reason: 'quiet-hours', at: '2027-01-12T17:45:00.000Z' },
      undefined,
      { status: 'failed', error: 'the media URL answered 404', at: '2027-01-12T17:45:00.000Z' },
    ])
  })
})
