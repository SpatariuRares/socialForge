import { describe, expect, it } from 'vitest'
import { signalsConfigFromEnv } from '../server/publishing/signals/config'

describe('signalsConfigFromEnv', () => {
  it('defaults to 1 post per day and a quota of 2 reels per week', () => {
    expect(signalsConfigFromEnv({})).toEqual({ postsPerDay: 1, reelQuota: 2, horizonDays: 14 })
  })

  it('reads STUDIO_POSTS_PER_DAY and STUDIO_REEL_QUOTA', () => {
    expect(signalsConfigFromEnv({ STUDIO_POSTS_PER_DAY: '2', STUDIO_REEL_QUOTA: ' 0 ', STUDIO_HORIZON_DAYS: '0' })).toEqual({
      postsPerDay: 2,
      reelQuota: 0,
      horizonDays: 0,
    })
  })

  it('rejects a value that is not a whole number', () => {
    expect(() => signalsConfigFromEnv({ STUDIO_REEL_QUOTA: 'two' })).toThrow(
      'STUDIO_REEL_QUOTA must be a whole number of 0 or more, got "two"',
    )
    expect(() => signalsConfigFromEnv({ STUDIO_HORIZON_DAYS: '-1' })).toThrow(
      'STUDIO_HORIZON_DAYS must be a whole number of 0 or more, got "-1"',
    )
    expect(() => signalsConfigFromEnv({ STUDIO_POSTS_PER_DAY: '0' })).toThrow(
      'STUDIO_POSTS_PER_DAY must be a whole number of 1 or more, got "0"',
    )
  })
})
