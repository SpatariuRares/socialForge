import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import type { CalendarSource } from '../server/publishing/calendar'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import type { CalendarData } from '../shared/calendar'
import { needsSymlinks } from './symlinks'
import { calendarId } from '../shared/postIdentity'

let scratch: string
let server: Server
let url: string
let calendar: CalendarSource
const post = calendarId('carousels/planned/2026-12-20-orbit', 'carousel')
const current = { post, from: '2026-12-20', current: 'draft' }
const day = '2026-12-23'
const path = (...parts: string[]) => join(scratch, ...parts)
const content = (state: string, id = 'orbit') => path('content', state, id)
const scheduled = (date: string) => path('planned', date + '-orbit')
const setup = () => ({
  project: { contentDir: path('content') },
  datedFolders: [{ dir: path('planned'), kind: 'carousel' as const, label: 'carousels/planned' }],
  draftFolders: [{ dir: path('drafts'), kind: 'carousel' as const, label: 'carousels/drafts' }],
  rendersDir: path('renders'),
  today: () => '2026-12-19',
})
/** The profile calendar as Studio builds it with planning on, in production order. */
const profileCalendar = (today = '2026-12-19', horizonDays = 12) => {
  const { project, datedFolders, rendersDir } = setup()
  return createProfileCalendar({
    project, datedFolders, candidates: { rendersDir }, planning: { ...setup(), today: () => today },
    signals: { postsPerDay: 1, reelQuota: 2, horizonDays }, today: () => today,
  })
}
const load = async (): Promise<CalendarData> => (await fetch(url + '/api/calendar')).json()
const save = (data: object, headers = {}) => fetch(url + '/api/plan', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data),
})

async function listen(edit = true) {
  const planning = setup()
  server = createStudioServer({ staticDir: path('public'), loadCalendar: () => calendar(), planning: edit ? planning : undefined })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

beforeEach(async (context) => {
  needsSymlinks(context)
  scratch = await mkdtemp(join(tmpdir(), 'studio-plan-'))
  const { project, datedFolders, rendersDir } = setup()
  for (const dir of [content('drafts'), path('content/approved'), path('content/published'), scheduled(current.from), path('drafts'), rendersDir]) {
    await mkdir(dir, { recursive: true })
  }
  await writeFile(join(content('drafts'), 'copy.json'), '{"formats":["carousel"],"hook":"Orbit"}')
  await writeFile(join(scheduled(current.from), 'delivery.json'), '{"state":"drafts","custom":3}')
  await symlink(join('..', 'planned', '2026-12-20-orbit'), path('renders/orbit'), 'dir')
  calendar = profileCalendar().forDisplay
})

afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('Studio editorial planning', () => {
  it('refuses a day before today for a post and for a candidate, and moves nothing', async () => {
    await listen()
    for (const body of [{ ...current, date: '2026-12-18' }, { candidate: 'orbit', current: 'draft', date: '2026-12-18' }]) {
      const response = await save(body)
      expect(response.status).toBe(422)
      expect(await response.json()).toEqual({ error: 'Choose today or a later day: a post cannot go on a day that has passed.' })
    }
    expect((await load()).posts).toMatchObject([{ id: post, date: current.from }])
  })

  it('moves a planned delivery to a new date and keeps its preview after a reload', async () => {
    await listen()
    expect(await load()).toMatchObject({ planning: true, posts: [{ id: post, offers: { move: { ok: true, by: 'plan' }, approve: { ok: true } } }] })
    const response = await save({ ...current, date: day })
    expect(response.status).toBe(200)
    const id = calendarId('carousels/planned/2026-12-23-orbit', 'carousel')
    expect(await response.json()).toEqual({ id, date: day, readiness: 'draft' })
    expect((await load()).posts).toMatchObject([{ id, date: day, readiness: 'draft', state: 'planned' }])
    expect(await readlink(path('renders/orbit'))).toEqual(join('..', 'planned', '2026-12-23-orbit'))
  })

  it('approves and returns a scheduled post to drafts, while preserving its delivery and date', async () => {
    await listen()
    for (const [before, after] of [['draft', 'approved'], ['approved', 'draft']]) {
      const response = await save({ ...current, current: before, readiness: after })
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ id: post, date: current.from, readiness: after })
      expect((await load()).posts).toMatchObject([{ id: post, date: current.from, state: 'planned', readiness: after }])
      const state = after === 'approved' ? 'approved' : 'drafts'
      expect(await readFile(join(content(state), 'copy.json'), 'utf8')).toContain('Orbit')
      expect(JSON.parse(await readFile(join(scheduled(current.from), 'delivery.json'), 'utf8'))).toEqual({ state, custom: 3 })
      expect(await readlink(path('renders/orbit'))).toBe(join('..', 'planned', '2026-12-20-orbit'))
    }
  })

  it('takes a planned post off the calendar and back to the drafts, approved or not', async () => {
    await listen()
    expect((await load()).posts[0].offers).toMatchObject({ move: { ok: true, by: 'plan' }, approve: { ok: true }, unplan: { ok: true } })
    expect((await save({ ...current, readiness: 'approved' })).status).toBe(200)
    const response = await save({ ...current, current: 'approved', date: null })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: 'orbit', readiness: 'draft' })
    const after = await load()
    expect(after.posts).toEqual([])
    expect(after.candidatePool).toMatchObject([{ id: 'orbit', state: 'drafts', offers: { approve: { ok: true }, move: { ok: true, by: 'plan' } } }])
    expect(await readFile(join(content('drafts'), 'copy.json'), 'utf8')).toContain('Orbit')
    expect(JSON.parse(await readFile(path('drafts/orbit/delivery.json'), 'utf8'))).toEqual({ state: 'drafts', custom: 3 })
    expect(await readlink(path('renders/orbit'))).toBe(join('..', 'drafts', 'orbit'))
    // Back on the calendar from the pool, as any candidate.
    expect((await save({ candidate: 'orbit', current: 'draft', date: day })).status).toBe(200)
    expect((await load()).posts).toMatchObject([{ id: calendarId('carousels/planned/2026-12-23-orbit', 'carousel'), readiness: 'draft' }])
  })

  it('refuses to take a post off the calendar with no drafts folder of its format, or a stale one', async () => {
    const planning = setup()
    server = createStudioServer({ staticDir: path('public'), loadCalendar: () => calendar(), planning: { ...planning, draftFolders: [] } })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const offers = (await load()).posts[0].offers
    expect(offers).toMatchObject({ move: { ok: true, by: 'plan' }, approve: { ok: true } })
    expect(offers?.unplan).toEqual({ ok: false, reason: 'This post has no drafts folder of its format to go back to.' })
    const refused = await save({ ...current, date: null })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ error: offers?.unplan.ok === false && offers.unplan.reason })
    expect((await save({ candidate: 'orbit', current: 'draft', date: null })).status).toBe(400)
    expect(await readlink(path('renders/orbit'))).toBe(join('..', 'planned', '2026-12-20-orbit'))
    expect((await load()).posts).toMatchObject([{ id: post, date: current.from }])
  })

  it('places an approved pool candidate without queueing it or retaining a second candidate', async () => {
    await mkdir(content('drafts', 'cloud'))
    await writeFile(join(content('drafts', 'cloud'), 'copy.json'), '{"formats":["carousel"]}')
    await mkdir(path('drafts/senza-data-cloud'))
    await symlink(join('..', 'drafts', 'senza-data-cloud'), path('renders/cloud'), 'dir')
    await listen()
    const before = await load()
    expect(before.candidatePool).toMatchObject([{ id: 'cloud', state: 'drafts', offers: { approve: { ok: true }, move: { ok: true, by: 'plan' } } }])
    const promote = await save({ candidate: 'cloud', current: 'draft', readiness: 'approved' })
    expect(promote.status).toBe(200)
    expect(await promote.json()).toEqual({ id: 'cloud', readiness: 'approved' })
    expect((await load()).candidatePool).toMatchObject([{ id: 'cloud', state: 'approved' }])
    const move = await save({ candidate: 'cloud', current: 'approved', date: day })
    expect(move.status).toBe(200)
    const after = await load()
    expect(after.candidatePool).toEqual([])
    expect(after.posts[1]).toMatchObject({ date: day, readiness: 'approved', state: 'planned', name: 'cloud' })
    expect(await readlink(path('renders/cloud'))).toBe(join('..', 'planned', '2026-12-23-cloud'))
    expect((await save({ candidate: 'cloud', current: 'approved', date: day })).status).toBe(409)
  })

  it('disables the endpoint and leaves the original calendar intact without opt-in', async () => {
    await listen(false)
    const data = await load()
    expect(data.planning).toBeUndefined()
    expect(data.posts[0].offers?.move).toEqual({ ok: false, reason: 'Local editorial changes are off for this profile.' })
    expect((await save({ ...current, date: day })).status).toBe(404)
    expect(await load()).toEqual(data)
  })

  it('rejects invalid dates, unknown identities, forged transitions and non-local writes', async () => {
    await listen()
    const before = await load()
    expect((await save({ ...current, date: day }, { Origin: 'https://other.invalid' })).status).toBe(403)
    expect((await save({ ...current, date: day }, { 'Content-Type': 'text/plain' })).status).toBe(415)
    for (const data of [
      { ...current, date: '2026-02-29' }, { ...current, date: '../bad' }, { ...current, date: day, readiness: 'approved' },
      { ...current, post: '../orbit', date: day }, { ...current, readiness: 'published' },
      { ...current, current: 'approved', date: day }, { ...current, from: day, readiness: 'approved' },
      { ...current, candidate: 'orbit', readiness: 'approved' },
    ]) {
      const response = await save(data)
      expect(response.status).toBeGreaterThanOrEqual(400)
      expect(response.status).toBeLessThan(500)
      expect((await response.json()).error).not.toContain(scratch)
    }
    expect(await load()).toEqual(before)
  })

  it('resolves two simultaneous moves against fresh data and saves only one', async () => {
    await listen()
    const results = await Promise.all([day, '2026-12-24'].map((date) => save({ ...current, date })))
    expect(results.map((result) => result.status).sort()).toEqual([200, 409])
    const winner = await results.find((result) => result.ok)!.json()
    expect((await load()).posts).toMatchObject([{ date: winner.date, id: winner.id }])
    expect(await readlink(path('renders/orbit'))).toBe(join('..', 'planned', winner.date + '-orbit'))
  })

  it.each(['queued', 'published', 'unknown-queue', 'queued-alias'] as const)('locks %s on a stale client', async (state) => {
    await listen()
    expect((await load()).posts[0].offers?.move).toEqual({ ok: true, by: 'plan' })
    const original = calendar
    calendar = async () => {
      const view = await original()
      const item = view.posts[0]
      if (state === 'unknown-queue') view.problems = [{ source: 'queue', path: 'manifest.json', message: 'Unavailable' }]
      else if (state === 'queued-alias') view.posts.push({ ...item, id: calendarId('queue', 'carousel'), cf: 'queue/orbit', state: 'queued', dateSource: 'queue' })
      else item.state = state
      return view
    }
    expect((await load()).posts[0].offers).toMatchObject({ move: { ok: false }, approve: { ok: false }, unplan: { ok: false } })
    expect((await save({ ...current, date: day })).status).toBe(409)
    expect((await save({ ...current, readiness: 'approved' })).status).toBe(409)
    expect(await readFile(join(content('drafts'), 'copy.json'), 'utf8')).toContain('Orbit')
    expect(await readlink(path('renders/orbit'))).toBe(join('..', 'planned', '2026-12-20-orbit'))
  })

  it('refuses a change the post does not offer, with the reason its offers give', async () => {
    await listen()
    expect((await save({ ...current, readiness: 'approved' })).status).toBe(200)
    const offers = (await load()).posts[0].offers
    expect(offers?.approve).toEqual({ ok: false, reason: 'It is already approved.' })
    const refused = await save({ ...current, current: 'approved', readiness: 'approved' })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ error: 'It is already approved.' })
  })

  it('refuses a collision or a linked delivery file before changing approval', async () => {
    await listen()
    await mkdir(content('approved'))
    expect((await save({ ...current, readiness: 'approved' })).status).toBe(409)
    await rename(content('approved'), path('occupied'))
    await rename(join(scheduled(current.from), 'delivery.json'), path('metadata'))
    await symlink(path('metadata'), join(scheduled(current.from), 'delivery.json'))
    expect((await save({ ...current, readiness: 'approved' })).status).toBe(409)
    expect(await readFile(path('metadata'), 'utf8')).toEqual('{"state":"drafts","custom":3}')
    expect((await load()).posts[0].readiness).toBe('draft')
  })

  it('keeps unscheduled drafts available in an editable calendar even with no empty day', async () => {
    await mkdir(content('drafts', 'cloud'))
    await writeFile(join(content('drafts', 'cloud'), 'copy.json'), '{"formats":["carousel"]}')
    // Today is the day of the only planned post: no empty day is left to fill.
    calendar = profileCalendar('2026-12-20', 0).forDisplay
    expect((await calendar()).signals?.emptyDays).toEqual([])
    await listen()
    const data = await load()
    expect(data.candidates).toEqual([])
    expect(data.candidatePool?.find((c) => c.id === 'cloud')?.offers).toMatchObject({ approve: { ok: true }, move: { ok: false, reason: 'This post has no movable delivery.' } })
  })
})
