import { describe, expect, it } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import { withSignals } from '../server/signals'
import { readProjectCalendar } from '../server/project'
import { exampleContentDir } from './contract'

const post = (date: string, kind: CalendarPost['kind']): CalendarPost => ({
  id: `published/${date}#${kind}`,
  cf: `published/${date}`,
  name: date,
  kind,
  date,
  state: 'published',
})

describe('withSignals', () => {
  it('adds the empty days and the weekly reels to the posts of any source', async () => {
    const posts = [post('2026-12-19', 'reel'), post('2026-12-22', 'carousel')]
    const load = withSignals(async () => ({ posts }), { postsPerDay: 1, reelQuota: 2, today: () => '2026-12-19' })

    expect(await load()).toEqual({
      posts,
      signals: {
        postsPerDay: 1,
        emptyDays: [
          { date: '2026-12-20', count: 0 },
          { date: '2026-12-21', count: 0 },
        ],
        reelQuota: 2,
        weeklyReels: [{ week: '2026-12-14', reels: 1 }],
      },
    })
  })

  it('reads today again on every load', async () => {
    let today = '2026-12-19'
    const load = withSignals(async () => ({ posts: [post('2026-12-21', 'image')] }), {
      postsPerDay: 1,
      reelQuota: 2,
      today: () => today,
    })

    expect((await load()).signals?.emptyDays).toHaveLength(2)
    today = '2026-12-21'
    expect((await load()).signals?.emptyDays).toEqual([])
  })

  it('works on the project calendar', async () => {
    const load = withSignals(() => readProjectCalendar({ contentDir: exampleContentDir }), {
      postsPerDay: 1,
      reelQuota: 2,
      today: () => '2026-12-18',
    })

    expect((await load()).signals).toMatchObject({
      // The recorded image on the 20th, the dated approved reel on the 22nd, the dated draft on the 23rd.
      emptyDays: [{ date: '2026-12-18', count: 0 }, { date: '2026-12-19', count: 0 }, { date: '2026-12-21', count: 0 }],
      weeklyReels: [{ week: '2026-12-21', reels: 1 }],
    })
  })
})
