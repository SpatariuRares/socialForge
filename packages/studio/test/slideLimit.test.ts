import { describe, expect, it } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import { withSlideLimit } from '../server/attention'
import { withSignals } from '../server/signals'

const carousel = (folder: string, date: string, slides?: number): CalendarPost => ({
  id: `scheduled/${folder}#carousel`,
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
        message: '11 slides: Meta Business Suite cannot schedule it, publish by hand',
      },
    ])
  })
})
