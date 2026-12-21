import { describe, expect, it } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import { withSlideLimit } from '../server/publishing/attention'
import { withSignals } from '../server/publishing/signals'
import { calendarId } from '../shared/postIdentity'

const carousel = (folder: string, date: string, slides?: number): CalendarPost => ({
  id: calendarId(`scheduled/${folder}`, 'carousel'),
  cf: `scheduled/${folder}`,
  name: folder,
  kind: 'carousel',
  date,
  state: 'planned',
  ...(slides !== undefined && { slides }),
})

describe('withSlideLimit', () => {
  it('flags carousels over 10 slides and lists those of the horizon in Needs attention', async () => {
    const posts = [
      carousel('2026-12-10-past', '2026-12-10', 12),
      carousel('2026-12-20-ten', '2026-12-20', 10),
      carousel('2026-12-21-eleven', '2026-12-21', 11),
      carousel('2026-12-21-unknown', '2026-12-21'),
      { ...carousel('2026-12-22-reel', '2026-12-22', 14), id: 'scheduled/2026-12-22-reel#reel', kind: 'reel' as const },
    ]
    const signals = withSignals(async () => ({ posts, attention: [] }), { postsPerDay: 1, reelQuota: 2, horizonDays: 3, today: () => '2026-12-19' })

    const data = await withSlideLimit(signals, { today: () => '2026-12-19' })()

    expect(data.posts.filter((post) => post.overSlideLimit).map((post) => post.id)).toEqual([
      'scheduled/2026-12-10-past#carousel',
      'scheduled/2026-12-21-eleven#carousel',
    ])
    expect(data.attention).toEqual([
      {
        kind: 'over-10-slides',
        post: 'scheduled/2026-12-21-eleven#carousel',
        date: '2026-12-21',
        message: '11 slides: the Instagram API publishes at most 10, so Studio cannot publish it automatically. Export it from its details and publish by hand',
      },
    ])
  })
})

describe('withSlideLimit on published posts', () => {
  it('marks only the carousels not yet published by any source', async () => {
    const posts: CalendarPost[] = [
      carousel('2026-12-21-planned', '2026-12-21', 12),
      { ...carousel('2026-12-15-recorded', '2026-12-15', 12), state: 'published' },
      { ...carousel('2026-12-16-on-instagram', '2026-12-16', 12), published: { media: '17900000000000001' } },
      { ...carousel('2026-12-17-by-hand', '2026-12-17', 12), readiness: 'published' },
      { ...carousel('2026-12-18-moved', '2026-12-18', 12), cf: 'posted/2026-12-18-moved', id: 'posted/2026-12-18-moved#carousel' },
    ]

    const data = await withSlideLimit(async () => ({ posts }), { today: () => '2026-12-19', publishedFolders: ['posted'] })()

    expect(data.posts.filter((post) => post.overSlideLimit).map((post) => post.id)).toEqual(['scheduled/2026-12-21-planned#carousel'])
  })
})
