import { describe, expect, it } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import { withRenderCheck } from '../server/publishing/attention'
import { calendarId } from '../shared/postIdentity'

const carousel = (folder: string, date: string, extra: Partial<CalendarPost> = {}): CalendarPost => ({
  id: calendarId(`scheduled/${folder}`, 'carousel'),
  cf: `scheduled/${folder}`,
  name: folder,
  kind: 'carousel',
  date,
  state: 'planned',
  ...extra,
})

describe('withRenderCheck', () => {
  it('lists the posts not rendered from today to the end of the horizon in Needs attention', async () => {
    const posts = [
      carousel('2026-12-10-past', '2026-12-10', { unrendered: true }),
      carousel('2026-12-20-rendered', '2026-12-20'),
      carousel('2026-12-27-bare', '2026-12-27', { unrendered: true }),
      carousel('2027-02-01-later', '2027-02-01', { unrendered: true }),
    ]
    const source = async () => ({ posts, attention: [], signals: { horizonEnd: '2027-01-05' } as never })

    const data = await withRenderCheck(source, { today: () => '2026-12-20' })()

    expect(data.attention).toEqual([
      { kind: 'not-rendered', post: 'scheduled/2026-12-27-bare#carousel', date: '2026-12-27', message: 'render it in ReelForge' },
    ])
    expect(data.posts).toEqual(posts)
  })

  it('adds no attention list when there is nothing to report', async () => {
    const data = await withRenderCheck(async () => ({ posts: [carousel('2026-12-20-rendered', '2026-12-20')] }), { today: () => '2026-12-20' })()
    expect(data.attention).toBeUndefined()
  })
})
