// The analytics bucket-file contract (contracts/analytics): every valid example is read, every invalid one refused.
import { describe, expect, it } from 'vitest'
import { readFollow } from '../../../../contracts/analytics/follow'
import { readReadings } from '../../../../contracts/analytics/readings'
import follow from '../../../../contracts/analytics/examples/valid/follow.json'
import followSchedule from '../../../../contracts/analytics/examples/valid/follow-schedule.json'
import readings from '../../../../contracts/analytics/examples/valid/readings.json'
import followUnknownVersion from '../../../../contracts/analytics/examples/invalid/follow-unknown-version.json'
import followPostsNotAList from '../../../../contracts/analytics/examples/invalid/follow-posts-not-a-list.json'
import followInvalidPosts from '../../../../contracts/analytics/examples/invalid/follow-invalid-posts.json'
import followUnknownSchedule from '../../../../contracts/analytics/examples/invalid/follow-unknown-schedule.json'
import readingsUnknownVersion from '../../../../contracts/analytics/examples/invalid/readings-unknown-version.json'
import readingsMetricNotANumber from '../../../../contracts/analytics/examples/invalid/readings-metric-not-a-number.json'
import readingsWithoutAt from '../../../../contracts/analytics/examples/invalid/readings-without-at.json'
import readingsDayZero from '../../../../contracts/analytics/examples/invalid/readings-day-zero.json'

const text = (value: unknown) => JSON.stringify(value)

describe('the analytics contract examples', () => {
  it('reads the valid follow list and readings file', () => {
    // A follow list that names no schedule is read at 2, 7 and 28 days.
    expect(readFollow(text(follow))).toEqual({ ok: true, schedule: '2-7-28', posts: follow.posts, skipped: [] })
    expect(readFollow(text(followSchedule))).toEqual({ ok: true, schedule: '1-3-7', posts: followSchedule.posts, skipped: [] })
    expect(readReadings(text(readings))).toEqual({ ok: true, file: readings })
  })

  it.each([
    ['follow-unknown-version', followUnknownVersion, 'unknown version 2'],
    ['follow-posts-not-a-list', followPostsNotAList, '`posts` is not a list'],
    ['follow-unknown-schedule', followUnknownSchedule, 'unknown schedule "1-2-3"'],
  ])('refuses %s', (_name, example, reason) => {
    expect(readFollow(text(example))).toEqual({ ok: false, reason })
  })

  it('skips each invalid entry of follow-invalid-posts and keeps the valid one', () => {
    const read = readFollow(text(followInvalidPosts))
    expect(read).toEqual({
      ok: true,
      schedule: '2-7-28',
      posts: [followInvalidPosts.posts[0]],
      skipped: [
        { index: 1, reason: '`format` is neither carousel nor reel' },
        { index: 2, reason: '`id` is not a media id' },
        { index: 3, reason: '`published` is not an ISO 8601 moment with its offset' },
        { index: 4, reason: 'no `post`' },
        { index: 5, reason: 'not an object' },
      ],
    })
  })

  it.each([
    ['readings-unknown-version', readingsUnknownVersion, 'unknown version 2'],
    ['readings-metric-not-a-number', readingsMetricNotANumber, 'metric views of reading 2 is neither a number nor null'],
    ['readings-without-at', readingsWithoutAt, 'reading 2 has no `at` moment'],
    ['readings-day-zero', readingsDayZero, 'checkpoint "0" is not a positive day'],
  ])('refuses %s', (_name, example, reason) => {
    expect(readReadings(text(example))).toEqual({ ok: false, reason })
  })
})
