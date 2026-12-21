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
import { readStatus, scrubToken } from '../../../../contracts/analytics/status'
import statusOk from '../../../../contracts/analytics/examples/valid/status-ok.json'
import statusPermission from '../../../../contracts/analytics/examples/valid/status-permission.json'
import statusToken from '../../../../contracts/analytics/examples/valid/status-token.json'
import statusRateLimited from '../../../../contracts/analytics/examples/valid/status-rate-limited.json'
import statusMedia from '../../../../contracts/analytics/examples/valid/status-media.json'
import statusMediaWithoutId from '../../../../contracts/analytics/examples/invalid/status-media-without-id.json'
import { readTokenFile } from '../../../../contracts/queue/token'
import token from '../../../../contracts/queue/examples/valid/token.json'
import tokenSeeded from '../../../../contracts/queue/examples/valid/token-seeded.json'
import tokenNoToken from '../../../../contracts/queue/examples/invalid/token-no-token.json'
import tokenUnknownVersion from '../../../../contracts/queue/examples/invalid/token-unknown-version.json'
import statusUnknownState from '../../../../contracts/analytics/examples/invalid/status-unknown-state.json'
import statusWithoutAction from '../../../../contracts/analytics/examples/invalid/status-without-action.json'
import statusRateLimitedWithoutResume from '../../../../contracts/analytics/examples/invalid/status-rate-limited-without-resume.json'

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

  it.each([
    ['status-ok', statusOk],
    ['status-permission', statusPermission],
    ['status-token', statusToken],
    ['status-rate-limited', statusRateLimited],
    ['status-media', statusMedia],
  ])('reads the valid status file %s', (_name, example) => {
    expect(readStatus(text(example))).toEqual({ ok: true, status: example })
  })

  it.each([
    ['status-unknown-state', statusUnknownState, '`state` is not one of ok, permission, token, rate-limited'],
    ['status-without-action', statusWithoutAction, 'state permission has no `message` and `action`'],
    ['status-rate-limited-without-resume', statusRateLimitedWithoutResume, 'state rate-limited has no `resume_after` moment'],
    ['status-media-without-id', statusMediaWithoutId, 'media problem 1 has no media `id`'],
  ])('refuses %s', (_name, example, reason) => {
    expect(readStatus(text(example))).toEqual({ ok: false, reason })
  })

  it('scrubs the token from any URL a status text quotes', () => {
    expect(scrubToken('GET https://graph.instagram.com/v27.0/1/insights?metric=views&access_token=IGabc123 failed')).toBe(
      'GET https://graph.instagram.com/v27.0/1/insights?metric=views&access_token=[token] failed',
    )
  })
})

describe('the queue contract token.json the collector reads', () => {
  it.each([
    ['token', token],
    ['token-seeded', tokenSeeded],
  ])('reads the valid example %s', (_name, example) => {
    expect(readTokenFile(text(example))).toEqual({ ok: true, file: example })
  })

  it.each([
    ['token-no-token', tokenNoToken, 'holds no token'],
    ['token-unknown-version', tokenUnknownVersion, 'has an unknown version 2'],
    ['no refreshed_at', { version: 1, token: 'IGexample-not-real', expires_at: null }, 'has no `refreshed_at` moment'],
    ['no expires_at', { version: 1, token: 'IGexample-not-real', refreshed_at: '2027-01-02T09:00:00.000Z' }, 'has no `expires_at` moment or null'],
    ['not JSON', '{oops', 'is not valid JSON'],
  ])('refuses %s, without the token in the reason', (_name, example, reason) => {
    const read = readTokenFile(typeof example === 'string' ? example : text(example))
    expect(read).toEqual({ ok: false, reason })
  })
})
