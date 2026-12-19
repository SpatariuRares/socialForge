import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readQueueCalendar } from '../server/sources/queue'

let queueDir: string

beforeEach(async () => {
  queueDir = await mkdtemp(join(tmpdir(), 'studio-queue-'))
})

afterEach(async () => {
  await rm(queueDir, { recursive: true, force: true })
})

/** An invented queue item in the format of the publishing queue manifest. */
function item(overrides: Record<string, unknown> = {}) {
  return {
    id: '2026-12-01-example-shop-reel',
    kind: 'reel',
    at: '2026-12-21T12:30:00+01:00',
    name: '2026-12-01-example-shop',
    cf: 'example-shop',
    caption: 'An invented caption.\n\n#example',
    files: ['https://media.example.org/social/0000/example-shop-reel.mp4'],
    ...overrides,
  }
}

async function writeManifest(items: unknown[], version: unknown = 1) {
  await writeFile(join(queueDir, 'manifest.json'), JSON.stringify({ version, items }))
}

describe('readQueueCalendar', () => {
  it('places a queued item on the day and time of its `at`, not of its id or name', async () => {
    await writeManifest([item()])

    expect(await readQueueCalendar({ dir: queueDir })).toEqual({
      posts: [
        {
          id: 'queue#2026-12-01-example-shop-reel',
          cf: 'example-shop',
          name: '2026-12-01-example-shop',
          kind: 'reel',
          date: '2026-12-21',
          time: '12:30',
          state: 'queued',
          dateSource: 'queue',
        },
      ],
    })
  })

  it('shows a queued post with several files as a carousel and with one file as an image', async () => {
    const slides = ['https://media.example.org/social/0001/post-1.jpg', 'https://media.example.org/social/0001/post-2.jpg']
    await writeManifest([
      item({ id: 'example-carousel-post', kind: 'post', at: '2026-12-21T18:30:00+01:00', files: slides }),
      item({ id: 'example-image-post', kind: 'post', at: '2026-12-22T18:30:00+01:00', files: slides.slice(0, 1) }),
    ])

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => [p.id, p.kind, p.date, p.time])).toEqual([
      ['queue#example-carousel-post', 'carousel', '2026-12-21', '18:30'],
      ['queue#example-image-post', 'image', '2026-12-22', '18:30'],
    ])
  })

  it('shows a queued item that went out as published, linked to its media id', async () => {
    await writeManifest([
      item(),
      item({ id: 'example-post', kind: 'post', at: '2026-12-21T18:30:00+01:00', files: ['a.jpg', 'b.jpg'] }),
      item({ id: 'example-later-reel', at: '2026-12-22T12:30:00+01:00' }),
    ])
    await writeFile(
      join(queueDir, 'published.json'),
      JSON.stringify({
        '2026-12-01-example-shop-reel': { media: '10000000000000001', permalink: 'https://www.instagram.com/reel/EXAMPLE1/' },
        'example-post': { media: '10000000000000002' },
        'an-item-no-longer-in-the-manifest': { media: '10000000000000003' },
      }),
    )

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => [p.id, p.state, p.published])).toEqual([
      ['queue#2026-12-01-example-shop-reel', 'published', { media: '10000000000000001', permalink: 'https://www.instagram.com/reel/EXAMPLE1/' }],
      ['queue#example-post', 'published', { media: '10000000000000002' }],
      ['queue#example-later-reel', 'queued', undefined],
    ])
  })

  it('stops with a clear error on a manifest version it does not know', async () => {
    await writeManifest([item()], 2)

    await expect(readQueueCalendar({ dir: queueDir })).rejects.toThrow(
      'queue manifest.json: version 2 is not supported, Studio reads version 1',
    )
  })

  it('skips an invalid item with a warning and keeps the others', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await writeManifest([
      item({ id: 'no-offset', at: '2026-12-21T12:30:00' }),
      item({ id: 'not-a-date', at: 'tomorrow' }),
      item({ id: 'unknown-kind', kind: 'story' }),
      item({ id: 'no-files', files: [] }),
      item({ id: 'no-name', name: 42 }),
      item({ id: '' }),
      'not an item',
      item({ id: 'valid-reel' }),
    ])

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => p.id)).toEqual(['queue#valid-reel'])
    expect(warn).toHaveBeenCalledTimes(7)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no-offset'))
    warn.mockRestore()
  })

  it('keeps items queued with a warning when published.json cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await writeManifest([item()])
    await writeFile(join(queueDir, 'published.json'), '{ not json')

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => p.state)).toEqual(['queued'])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('published.json'))
    warn.mockRestore()
  })

  it('ignores an outcome without a media id', async () => {
    await writeManifest([item()])
    await writeFile(join(queueDir, 'published.json'), JSON.stringify({ '2026-12-01-example-shop-reel': { permalink: 'x' } }))

    const calendar = await readQueueCalendar({ dir: queueDir })

    expect(calendar.posts.map((p) => [p.state, p.published])).toEqual([['queued', undefined]])
  })

  it('stops with a clear error when the manifest has no list of items', async () => {
    await writeFile(join(queueDir, 'manifest.json'), JSON.stringify({ version: 1 }))

    await expect(readQueueCalendar({ dir: queueDir })).rejects.toThrow(/items is not a list/)
  })

  it('fails when the queue folder has no manifest', async () => {
    await expect(readQueueCalendar({ dir: queueDir })).rejects.toThrow(/queue manifest not found/)
  })
})
