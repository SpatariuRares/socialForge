import { describe, expect, it } from 'vitest'
import { mergeCalendars } from '../server/publishing/calendar'
import type { CalendarPost } from '../shared/calendar'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

function post(id: string, date: string, time?: string): CalendarPost {
  return { id, cf: id, name: id, kind: 'reel', date, ...(time ? { time } : {}), state: 'queued' }
}

describe('mergeCalendars ordering', () => {
  it('puts the posts of every source on one calendar, by day and time', async () => {
    const source = mergeCalendars([
      async () => ({ posts: [post('b', '2026-12-21'), post('d', '2026-12-22')] }),
      async () => ({ posts: [post('c', '2026-12-21', '18:30'), post('a', '2026-12-21', '12:30')] }),
    ])

    expect((await source()).posts.map((p) => p.id)).toEqual(['b', 'a', 'c', 'd'])
  })
})

type Source = NonNullable<CalendarPost['dateSource']>

/** A post as a source reads it: `cf` is the post folder as that source names it. */
function from(dateSource: Source, cf: string, date: string, extra: Partial<CalendarPost> = {}): CalendarPost {
  const state = dateSource === 'publication' ? 'published' : dateSource === 'queue' ? 'queued' : 'planned'
  const id = dateSource === 'queue' ? queueCalendarId(cf) : calendarId(cf, 'reel')
  return { id, cf, name: cf, kind: 'reel', date, state, dateSource, ...extra }
}

const merged = (...sources: CalendarPost[][]) => mergeCalendars(sources.map((posts) => async () => ({ posts })))()

describe('mergeCalendars date precedence', () => {
  it('shows a post found in several sources once, on its publication.json date', async () => {
    const { posts } = await merged(
      [from('folder', 'out/reels/scheduled/2026-12-18-seed-round', '2026-12-18')],
      [from('queue', 'drafts/seed-round', '2026-12-19', { time: '12:30' })],
      [from('publication', 'published/seed-round', '2026-12-20')],
    )

    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ cf: 'published/seed-round', date: '2026-12-20', state: 'published', dateSource: 'publication' })
    expect(posts[0].time).toBeUndefined()
  })

  it('takes the queue at over the folder prefix, with its time', async () => {
    const { posts } = await merged(
      [from('folder', 'out/reels/scheduled/2026-12-18-seed-round', '2026-12-18')],
      [from('queue', 'drafts/seed-round', '2026-12-19', { time: '12:30' })],
    )

    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ date: '2026-12-19', time: '12:30', state: 'queued', dateSource: 'queue' })
    expect(posts[0].alsoIn).toEqual([{ dateSource: 'folder', cf: 'out/reels/scheduled/2026-12-18-seed-round' }])
  })

  it('falls back to the folder prefix when no other source has the post', async () => {
    const { posts } = await merged([from('folder', 'out/reels/scheduled/2026-12-18-seed-round', '2026-12-18')], [])

    expect(posts).toEqual([expect.objectContaining({ date: '2026-12-18', dateSource: 'folder' })])
  })

  it('keeps the media id of the queue on the post publication.json dates', async () => {
    const published = { media: '1001', permalink: 'https://www.instagram.com/reel/EXAMPLE_2/' }
    const { posts } = await merged(
      [from('queue', 'seed-round', '2026-12-19', { state: 'published', published })],
      [from('publication', 'published/seed-round', '2026-12-20')],
    )

    expect(posts).toEqual([expect.objectContaining({ date: '2026-12-20', dateSource: 'publication', published })])
  })

  it('keeps the queue item id on a post another source dates', async () => {
    const { posts } = await merged(
      [from('queue', 'seed-round', '2026-12-19', { queueItem: '2026-12-19-seed-round-reel' })],
      [from('publication', 'published/seed-round', '2026-12-20')],
    )

    expect(posts).toEqual([expect.objectContaining({ dateSource: 'publication', queueItem: '2026-12-19-seed-round-reel' })])
  })

  it('keeps the last publisher round of a queue item on a post another source dates', async () => {
    const lastRound = { status: 'postponed' as const, reason: 'spacing' as const, at: '2026-12-19T08:00:00.000Z' }
    const { posts } = await merged(
      [from('queue', 'seed-round', '2026-12-19', { queueItem: '2026-12-19-seed-round-reel', lastRound })],
      [from('publication', 'published/seed-round', '2026-12-20')],
    )

    expect(posts).toEqual([expect.objectContaining({ dateSource: 'publication', lastRound })])
  })

  it('keeps apart different posts, other formats and dated folders of another day', async () => {
    const { posts } = await merged(
      [
        from('folder', 'out/reels/scheduled/2026-12-18-weekly', '2026-12-18'),
        from('folder', 'out/reels/scheduled/2026-12-25-weekly', '2026-12-25'),
      ],
      [from('queue', 'drafts/runway', '2026-12-18'), from('queue', '', '2026-12-18')],
      [from('publication', 'published/seed-round', '2026-12-18', { id: calendarId('published/seed-round', 'carousel'), kind: 'carousel' })],
      [from('publication', 'published/seed-round', '2026-12-20')],
    )

    expect(posts.map((p) => `${p.date} ${p.id}`)).toEqual([
      '2026-12-18 out/reels/scheduled/2026-12-18-weekly#reel',
      '2026-12-18 published/seed-round#carousel',
      '2026-12-18 queue#',
      '2026-12-18 queue#drafts/runway',
      '2026-12-20 published/seed-round#reel',
      '2026-12-25 out/reels/scheduled/2026-12-25-weekly#reel',
    ])
  })

  it('merges a dated project folder with the same scheduled folder of another source', async () => {
    const { posts } = await merged(
      [from('folder', 'drafts/2026-12-23-seed-round', '2026-12-23')],
      [from('folder', 'out/reels/scheduled/2026-12-23-seed-round', '2026-12-23')],
    )

    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ cf: 'drafts/2026-12-23-seed-round', dateSource: 'folder' })
    expect(posts[0].alsoIn).toEqual([{ dateSource: 'folder', cf: 'out/reels/scheduled/2026-12-23-seed-round' }])
  })
})
