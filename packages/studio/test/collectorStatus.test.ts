import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStudioServer } from '../server/app'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import type { R2Config } from '../server/publishing/scheduling/r2Store'
import type { CalendarData } from '../shared/calendar'
import { fakeS3, type FakeS3 } from './fakeS3'

const STATUS = 'queue/analytics/status.json'
const r2: R2Config = {
  accountId: 'testaccount', accessKeyId: 'test-access-key-id', secretAccessKey: 'test-secret-access-key',
  publicBucket: 'media', privateBucket: 'queue', publicUrl: 'https://media.example.org',
}
const ACTION = 'seed a new token: log in again with the publisher (packages/publisher/README.md), granting instagram_business_manage_insights; collection resumes on its own at the next hourly run'

let root: string
let server: Server
let baseUrl: string
let s3: FakeS3

async function start() {
  const calendar = createProfileCalendar({ project: { contentDir: join(root, 'content') }, timeZone: 'UTC', r2 }, { r2: { fetch: s3.fetch } })
  server = createStudioServer({ staticDir: root, loadCalendar: calendar.forDisplay })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

async function loadCalendar(): Promise<CalendarData> {
  const response = await fetch(`${baseUrl}/api/calendar`)
  expect(response.status).toBe(200)
  return response.json()
}

const analyticsProblems = (data: CalendarData) => (data.problems ?? []).filter((problem) => problem.source === 'analytics')

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-collector-status-'))
  s3 = fakeS3()
  await mkdir(join(root, 'content', 'published'), { recursive: true })
})

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

describe('Studio shows why the Insights collector stopped, with what to do', () => {
  it('names the missing permission and what to do', async () => {
    s3.put(STATUS, JSON.stringify({
      version: 1, state: 'permission', since: '2026-12-03T09:00:00.000Z', permission: 'instagram_business_manage_insights', code: 10,
      message: 'Instagram refused the Insights: the token lacks the instagram_business_manage_insights permission (403: (#10) Application does not have permission for this action, code 10)',
      action: ACTION,
    }))
    await start()

    const data = await loadCalendar()

    expect(analyticsProblems(data)).toEqual([{
      source: 'analytics',
      path: STATUS,
      message: `Insights collection stopped since 2026-12-03T09:00:00.000Z: Instagram refused the Insights: the token lacks the instagram_business_manage_insights permission (403: (#10) Application does not have permission for this action, code 10). What to do: ${ACTION}.`,
    }])
  })

  it('says until when a rate limit pauses the collection', async () => {
    s3.put(STATUS, JSON.stringify({
      version: 1, state: 'rate-limited', since: '2026-12-03T09:00:00.000Z', code: 4, resume_after: '2026-12-03T10:30:00.000Z',
      message: 'Instagram limits the rate of calls (400: (#4) Application request limit reached, code 4)',
      action: 'nothing to do: the collection is paused and resumes on its own after 2026-12-03T10:30:00.000Z',
    }))
    await start()

    const [problem] = analyticsProblems(await loadCalendar())

    expect(problem?.message).toBe(
      'Insights collection paused until 2026-12-03T10:30:00.000Z: Instagram limits the rate of calls (400: (#4) Application request limit reached, code 4). What to do: nothing to do: the collection is paused and resumes on its own after 2026-12-03T10:30:00.000Z.',
    )
  })

  it('names each media the collector skipped on its own, while it collects the others', async () => {
    s3.put(STATUS, JSON.stringify({
      version: 1, state: 'ok', since: '2026-12-03T09:00:00.000Z',
      media: [{ id: '17900000002', code: 10, message: 'media 17900000002 day 7: 403: (#10) Application does not have permission for this action, code 10' }],
    }))
    await start()

    const data = await loadCalendar()

    expect(analyticsProblems(data)).toEqual([{
      source: 'analytics',
      path: STATUS,
      message: 'Insights of media 17900000002 not read since 2026-12-03T09:00:00.000Z: media 17900000002 day 7: 403: (#10) Application does not have permission for this action, code 10. The collector tries it again at its next hourly run.',
    }])
  })

  it('shows nothing while the collector is collecting, or has written no status', async () => {
    await start()
    expect(analyticsProblems(await loadCalendar())).toEqual([])

    s3.put(STATUS, JSON.stringify({ version: 1, state: 'ok', since: '2026-12-03T10:00:00.000Z' }))
    expect(analyticsProblems(await loadCalendar())).toEqual([])
  })

  it('shows the stop gone at the next load once the collector clears it', async () => {
    s3.put(STATUS, JSON.stringify({ version: 1, state: 'token', since: '2026-12-03T09:00:00.000Z', code: 190, subcode: 463, message: 'Instagram refused the token: the token has expired', action: ACTION }))
    await start()
    expect(analyticsProblems(await loadCalendar())).toHaveLength(1)

    s3.put(STATUS, JSON.stringify({ version: 1, state: 'ok', since: '2026-12-03T10:00:00.000Z' }))
    expect(analyticsProblems(await loadCalendar())).toEqual([])
  })

  it('never shows a token or a URL holding it, even if the status quotes one', async () => {
    s3.put(STATUS, JSON.stringify({
      version: 1, state: 'token', since: '2026-12-03T09:00:00.000Z', code: 190,
      message: 'Instagram refused the token: GET https://graph.instagram.com/v27.0/1/insights?metric=views&access_token=IGleaked-token-999 failed',
      action: ACTION,
    }))
    await start()

    const data = await loadCalendar()

    expect(JSON.stringify(data)).not.toContain('IGleaked-token-999')
    expect(analyticsProblems(data)[0]?.message).toContain('access_token=[token]')
  })

  it('shows a refused status file as a problem', async () => {
    s3.put(STATUS, JSON.stringify({ version: 1, state: 'permission', since: '2026-12-03T09:00:00.000Z' }))
    await start()

    expect(analyticsProblems(await loadCalendar())).toEqual([
      { source: 'analytics', path: STATUS, message: 'the status of the Insights collector is refused (state permission has no `message` and `action`)' },
    ])
  })

  it('shows a failed read with its status and without credentials', async () => {
    s3.put(STATUS, JSON.stringify({ version: 1, state: 'ok', since: '2026-12-03T10:00:00.000Z' }))
    s3.failNext('GET', STATUS, 403)
    await start()

    const data = await loadCalendar()

    expect(analyticsProblems(data)).toEqual([expect.objectContaining({ source: 'analytics', path: STATUS, message: expect.stringContaining('403') })])
    expect(JSON.stringify(data)).not.toMatch(/test-secret-access-key|test-access-key-id/)
  })
})
