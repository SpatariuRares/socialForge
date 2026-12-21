import { describe, expect, it } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import { withSignals } from '../server/publishing/signals'
import { readProjectCalendar } from '../server/publishing/project'
import { exampleContentDir } from './contract'
import { calendarId } from '../shared/postIdentity'

const post = (date: string, kind: CalendarPost['kind']): CalendarPost => ({
  id: calendarId(`published/${date}`, kind),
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
        horizonDays: 0,
        horizonEnd: '2026-12-22',
        coveredUntil: '2026-12-22',
      },
    })
  })

  it('flags empty days up to the horizon and says how far the posts cover', async () => {
    const posts = [post('2026-12-19', 'reel'), post('2026-12-20', 'carousel'), post('2026-12-12', 'image')]
    const load = withSignals(async () => ({ posts }), { postsPerDay: 1, reelQuota: 2, horizonDays: 14, today: () => '2026-12-19' })

    const signals = (await load()).signals!
    expect(signals).toMatchObject({ horizonDays: 14, horizonEnd: '2027-01-02', coveredUntil: '2026-12-20' })
    expect(signals.emptyDays.map((day) => day.date)).toEqual([
      '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26',
      '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02',
    ])
  })

  it('has no covered day when nothing falls on or after today', async () => {
    const load = withSignals(async () => ({ posts: [post('2026-12-12', 'image')] }), {
      postsPerDay: 1,
      reelQuota: 2,
      horizonDays: 2,
      today: () => '2026-12-19',
    })

    const signals = (await load()).signals!
    expect(signals.coveredUntil).toBeUndefined()
    expect(signals.emptyDays).toHaveLength(3)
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
