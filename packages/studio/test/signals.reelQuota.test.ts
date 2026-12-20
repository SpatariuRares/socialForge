import { describe, expect, it } from 'vitest'
import { weeklyReels } from '../server/publishing/signals/reelQuota'

const post = (date: string, kind: 'reel' | 'carousel' | 'image') => ({ date, kind })

describe('weeklyReels', () => {
  it('counts the reels of each Monday-to-Sunday week', () => {
    const posts = [
      post('2026-12-14', 'reel'), // Monday
      post('2026-12-20', 'reel'), // Sunday, same week
      post('2026-12-21', 'reel'), // next Monday
      post('2026-12-22', 'carousel'),
    ]

    expect(weeklyReels(posts)).toEqual([
      { week: '2026-12-14', reels: 2 },
      { week: '2026-12-21', reels: 1 },
    ])
  })

  it('leaves out weeks without reels and groups weeks across a month end', () => {
    const posts = [post('2026-12-02', 'image'), post('2026-12-31', 'reel'), post('2027-01-03', 'reel')]

    expect(weeklyReels(posts)).toEqual([{ week: '2026-12-28', reels: 2 }])
  })
})
