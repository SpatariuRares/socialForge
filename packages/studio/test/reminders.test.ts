import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStudioServer } from '../server/app'
import { createMediaReader } from '../server/publishing/postMedia'
import type { CalendarData, CalendarPost } from '../shared/calendar'
import { hasReminder, remindersFile, remindersUrl } from '../shared/reminders'

const TODAY = '2026-12-21'
const NOW = new Date('2026-12-20T08:00:00Z')

const post = (over: Partial<CalendarPost> = {}): CalendarPost => ({
  id: 'approved/2026-12-22-harbour#carousel', cf: 'approved/2026-12-22-harbour', name: 'Harbour',
  kind: 'carousel', date: '2026-12-22', state: 'planned', readiness: 'approved', ...over,
})
const queued = post({ id: 'queue#42', cf: 'approved/lights', name: 'Lights', state: 'queued', date: '2026-12-23', time: '18:30' })

/** The content lines of a file, unfolded. */
const lines = (file: string) => file.replace(/\r\n /g, '').split('\r\n')

describe('which posts have a reminder', () => {
  it('those Ready, Queued or Failed from today on', () => {
    expect(hasReminder(post(), TODAY)).toBe(true)
    expect(hasReminder(post({ date: TODAY }), TODAY)).toBe(true)
    expect(hasReminder(queued, TODAY)).toBe(true)
    expect(hasReminder({ ...queued, lastRound: { status: 'failed', error: 'x', at: '' } }, TODAY)).toBe(true)
  })

  it('not a draft, a post already out or a day that has passed', () => {
    expect(hasReminder(post({ readiness: 'draft' }), TODAY)).toBe(false)
    expect(hasReminder(post({ state: 'published' }), TODAY)).toBe(false)
    expect(hasReminder(post({ publishedElsewhere: true }), TODAY)).toBe(false)
    expect(hasReminder(post({ date: '2026-12-20' }), TODAY)).toBe(false)
  })
})

describe('the iCalendar file', () => {
  it('puts a queued post at its time, read in the time zone of the profile', () => {
    const summer = { ...queued, date: '2026-07-01' }
    expect(lines(remindersFile([{ post: queued }], 'Europe/Rome', NOW))).toEqual(
      expect.arrayContaining(['DTSTAMP:20261220T080000Z', 'DTSTART:20261223T173000Z', 'DTEND:20261223T174500Z', 'SUMMARY:Goes out: Lights']),
    )
    expect(lines(remindersFile([{ post: summer }], 'Europe/Rome', NOW))).toContain('DTSTART:20260701T163000Z')
  })

  it('gives a post without a time its whole day, across a year', () => {
    const file = lines(remindersFile([{ post: post({ date: '2026-12-31' }) }], 'Europe/Rome', NOW))
    expect(file).toContain('DTSTART;VALUE=DATE:20261231')
    expect(file).toContain('DTEND;VALUE=DATE:20270101')
  })

  it('says in the title what to do', () => {
    const titles = [post(), post({ overSlideLimit: true }), { ...queued, lastRound: { status: 'failed' as const, error: 'x', at: '' } }]
      .map((entry) => lines(remindersFile([{ post: entry }], undefined, NOW)).find((line) => line.startsWith('SUMMARY:')))
    expect(titles).toEqual(['SUMMARY:Publish: Harbour', 'SUMMARY:Publish by hand: Harbour', 'SUMMARY:Failed\\, check it: Lights'])
  })

  it('keeps the caption whole and escaped, in lines of at most 75 bytes that never cut a character', () => {
    const caption = `Uno, due; tre \\ quattro\n\n${'🚀è'.repeat(60)}\r\n#fine`
    const file = remindersFile([{ post: post(), caption }], undefined, NOW)

    for (const line of file.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
    expect(file).not.toContain('\uFFFD')
    expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true)
    const description = lines(file).find((line) => line.startsWith('DESCRIPTION:'))?.slice('DESCRIPTION:'.length)
    expect(description).toBe(`Uno\\, due\\; tre \\\\ quattro\\n\\n${'🚀è'.repeat(60)}\\n#fine`)
  })

  it('identifies a post the same way when its day changes, and two posts apart', () => {
    const uid = (...posts: CalendarPost[]) => lines(remindersFile(posts.map((entry) => ({ post: entry })), undefined, NOW)).filter((line) => line.startsWith('UID:'))
    const moved = post({ id: 'approved/2026-12-29-harbour#carousel', cf: 'approved/2026-12-29-harbour', date: '2026-12-29' })
    expect(uid(moved)).toEqual(uid(post()))
    expect(new Set(uid(post(), moved, post({ kind: 'reel' }))).size).toBe(3)
  })
})

describe('GET /api/reminders.ics', () => {
  let root: string
  let server: Server
  let base: string
  let calendar: CalendarData

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'studio-reminders-'))
    const folder = join(root, 'approved/2026-12-22-harbour')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'caption.txt'), 'First line.\n\nSecond line. #sea\n')
    calendar = { timeZone: 'Europe/Rome', posts: [post(), queued, post({ id: 'd', readiness: 'draft', name: 'Not yet' })] }
    server = createStudioServer({
      staticDir: join(root, 'static'), today: () => TODAY, loadCalendar: async () => calendar,
      media: createMediaReader({ files: { contentDir: root } }),
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(root, { recursive: true, force: true })
  })

  it('downloads one event per post still to come, with the whole caption', async () => {
    const response = await fetch(base + remindersUrl())
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/calendar; charset=utf-8')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="social-forge-reminders.ics"')
    const file = lines(await response.text())
    expect(file.filter((line) => line.startsWith('SUMMARY:'))).toEqual(['SUMMARY:Publish: Harbour', 'SUMMARY:Goes out: Lights'])
    expect(file.filter((line) => line.startsWith('DESCRIPTION:'))).toEqual(['DESCRIPTION:First line.\\n\\nSecond line. #sea'])
  })

  it('downloads one post alone, named by its folder', async () => {
    const response = await fetch(base + remindersUrl(post().id))
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="2026-12-22-harbour.ics"')
    expect(lines(await response.text()).filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(1)
  })

  it('answers 404 for a draft, an unknown post and an empty calendar', async () => {
    expect((await fetch(base + remindersUrl('d'))).status).toBe(404)
    expect((await fetch(base + remindersUrl('none'))).status).toBe(404)
    calendar = { posts: [] }
    expect((await fetch(base + remindersUrl())).status).toBe(404)
  })
})
