import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { CalendarData, CalendarPost } from '../shared/calendar'
import { createStudioServer } from '../server/app'
import type { CalendarSource } from '../server/publishing/calendar'
import { withSignals } from '../server/publishing/signals'
import { withSameThemeSignal } from '../server/publishing/signals/sameTheme'
import { calendarId } from '../shared/postIdentity'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'studio-ideas-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function post(cf: string, date: string): CalendarPost {
  return { id: calendarId(cf, 'reel'), cf, name: cf, kind: 'reel', date, state: 'published' }
}

const withPlanningSignals = (source: CalendarSource) =>
  withSignals(source, { postsPerDay: 1, reelQuota: 2, today: () => '2026-11-01' })

async function fetchCalendar(loadCalendar: CalendarSource): Promise<CalendarData> {
  const server = createStudioServer({ staticDir: dir, loadCalendar })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/calendar`)
    return await response.json()
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

describe('calendar with the same-theme signal', () => {
  it('gives posts their themes from the ideas file and serves the flagged pairs', async () => {
    const ideasFile = join(dir, 'Ideas.md')
    await writeFile(
      ideasFile,
      ['# Ideas', '## Glossary', '- [[seed-round]]', '- [[2026-12-03-runway]]', '## Funding', '- [[runway]]'].join('\n'),
    )
    const source: CalendarSource = async () => ({
      posts: [
        post('published/2026-12-01-seed-round', '2026-12-01'),
        post('approved/2026-12-03-runway', '2026-12-03'),
        post('published/untitled', '2026-12-02'),
      ],
    })

    const calendar = await fetchCalendar(withSameThemeSignal(withPlanningSignals(source), { ideasFile, days: 3 }))

    expect(calendar.posts.map((p) => [p.cf, p.themes])).toEqual([
      ['published/2026-12-01-seed-round', ['Glossary']],
      ['approved/2026-12-03-runway', ['Glossary', 'Funding']],
      ['published/untitled', undefined],
    ])
    expect(calendar.signals?.sameTheme).toEqual([
      { theme: 'Glossary', posts: [calendarId('published/2026-12-01-seed-round', 'reel'), calendarId('approved/2026-12-03-runway', 'reel')], days: 2 },
    ])
  })

  it('reads the themes from a folder of notes, leaving out the ignored ones', async () => {
    const vault = join(dir, 'vault')
    await mkdir(join(vault, 'Carousels'), { recursive: true })
    await writeFile(join(vault, 'Carousels', 'Seed.md'), '---\ntemi: [page, funding]\nreelforge: seed-round\n---\n')
    await writeFile(join(vault, 'Runway.md'), '---\ntemi: [page, funding]\npost: "[[runway]]"\n---\n')
    await writeFile(join(vault, 'Hiring.md'), '---\ntemi: [page]\nreelforge: hiring\n---\n')
    const source: CalendarSource = async () => ({
      posts: [
        post('published/2026-12-01-seed-round', '2026-12-01'),
        post('approved/2026-12-03-runway', '2026-12-03'),
        post('approved/2026-12-02-hiring', '2026-12-02'),
      ],
    })

    const calendar = await fetchCalendar(
      withSameThemeSignal(withPlanningSignals(source), { ideasFile: vault, days: 3, ignore: ['Page'] }),
    )

    expect(calendar.posts.map((p) => p.themes)).toEqual([['funding'], ['funding'], undefined])
    expect(calendar.signals?.sameTheme).toEqual([
      { theme: 'funding', posts: [calendarId('published/2026-12-01-seed-round', 'reel'), calendarId('approved/2026-12-03-runway', 'reel')], days: 2 },
    ])
  })

  it('gives each themed post the other posts of each of its themes, by date, however far apart', async () => {
    const ideasFile = join(dir, 'Ideas.md')
    await writeFile(ideasFile, ['## Funding', '- [[seed-round]]', '- [[runway]]', '- [[valuation]]', '## Glossary', '- [[seed-round]]'].join('\n'))
    const source: CalendarSource = async () => ({
      posts: [
        post('published/2026-12-20-valuation', '2026-12-20'),
        { ...post('published/2026-12-01-seed-round', '2026-12-01'), id: calendarId('published/2026-12-01-seed-round', 'carousel'), kind: 'carousel' },
        post('published/2026-12-01-seed-round', '2026-12-01'),
        post('approved/2026-11-03-runway', '2026-11-03'),
      ],
    })

    const calendar = await fetchCalendar(withSameThemeSignal(withPlanningSignals(source), { ideasFile, days: 3 }))
    const seed = calendar.posts.find((p) => p.id === calendarId('published/2026-12-01-seed-round', 'reel'))

    expect(seed?.themeHistory).toEqual([
      {
        theme: 'Funding',
        posts: [
          { id: calendarId('approved/2026-11-03-runway', 'reel'), name: 'approved/2026-11-03-runway', kind: 'reel', date: '2026-11-03', state: 'published' },
          { id: calendarId('published/2026-12-20-valuation', 'reel'), name: 'published/2026-12-20-valuation', kind: 'reel', date: '2026-12-20', state: 'published' },
        ],
      },
    ])
  })

  it('still serves the posts, without themes, when the ideas file cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const source: CalendarSource = async () => ({ posts: [post('published/a', '2026-12-01')] })

    const calendar = await fetchCalendar(withSameThemeSignal(withPlanningSignals(source), { ideasFile: join(dir, 'missing.md'), days: 3 }))

    expect(calendar.posts).toMatchObject([post('published/a', '2026-12-01')])
    expect(calendar.signals).toEqual(expect.objectContaining({ postsPerDay: 1, reelQuota: 2, sameTheme: [] }))
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('lists in Needs attention the posts of the horizon without a theme, once per post folder', async () => {
    const file = join(dir, 'Ideas.md')
    await writeFile(file, ['## Funding', '- [[seed-round]]'].join('\n'))
    const planned = (cf: string, date: string, kind: CalendarPost['kind'] = 'reel'): CalendarPost => ({
      ...post(cf, date),
      id: calendarId(cf, kind),
      kind,
      state: 'planned',
    })
    const source: CalendarSource = async () => ({
      posts: [
        post('published/2026-10-20-old', '2026-10-20'),
        planned('scheduled/2026-11-02-seed-round', '2026-11-02'),
        planned('scheduled/2026-11-03-hiring', '2026-11-03', 'carousel'),
        planned('scheduled/2026-11-03-hiring', '2026-11-03', 'reel'),
        post('published/2026-11-01-runway', '2026-11-01'),
        planned('scheduled/2026-11-30-far', '2026-11-30'),
      ],
      attention: [{ kind: 'overdue', post: calendarId('x', 'reel'), date: '2026-10-01', message: 'dated 2026-10-01 and not published' }],
    })
    const signals = withSignals(source, { postsPerDay: 1, reelQuota: 2, horizonDays: 5, today: () => '2026-11-01' })

    const calendar = await fetchCalendar(withSameThemeSignal(signals, { ideasFile: file, days: 3, today: () => '2026-11-01' }))

    expect(calendar.attention).toEqual([
      { kind: 'overdue', post: calendarId('x', 'reel'), date: '2026-10-01', message: 'dated 2026-10-01 and not published' },
      { kind: 'no-theme', post: calendarId('published/2026-11-01-runway', 'reel'), date: '2026-11-01', message: 'no theme in the ideas source' },
      { kind: 'no-theme', post: calendarId('scheduled/2026-11-03-hiring', 'carousel'), date: '2026-11-03', message: 'no theme in the ideas source' },
      { kind: 'no-theme', post: calendarId('scheduled/2026-11-30-far', 'reel'), date: '2026-11-30', message: 'no theme in the ideas source' },
    ])
  })
})
