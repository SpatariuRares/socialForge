import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { createStudioServer, type StudioProfile } from '../server/app'
import { profilesFromEnv } from '../server/profiles'
import { composePublishing } from '../server/publishing/compose'
import { calendarId } from '../shared/postIdentity'

// Two profiles hold a post with the same id, so a write that crossed profiles would show.
let root: string
let server: Server
let baseUrl: string
const timeZone = process.env.TZ

const reel = calendarId('approved/2027-03-05-harbour-lights', 'reel')
const published = '2027-02-01-old-reel-reel'

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

/** Every file under a folder, by its relative path, with a hash of its bytes. */
async function snapshot(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    files[relative(dir, path)] = createHash('sha256').update(await readFile(path)).digest('hex')
  }
  return files
}

/** A page with one approved reel to schedule and one published reel still in its queue, to record. */
async function page(name: string) {
  const dir = join(root, name)
  await write(join(dir, 'content/approved/2027-03-05-harbour-lights/copy.json'), JSON.stringify({ name: 'Harbour lights', formats: ['reel'], caption: 'Lights.' }))
  await write(join(dir, 'content/approved/2027-02-01-old-reel/copy.json'), JSON.stringify({ name: 'Old reel', formats: ['reel'], caption: 'Old.' }))
  await write(join(dir, 'renders/harbour-lights/reel.mp4'), `${name} reel`)
  await write(join(dir, 'renders/harbour-lights/post-1.jpg'), `${name} cover`)
  const key = `${'a'.repeat(32)}/old-reel-reel.mp4`
  const item = {
    id: published,
    kind: 'reel',
    at: '2027-02-01T18:30:00+01:00',
    name: 'Old reel',
    cf: 'approved/2027-02-01-old-reel',
    caption: 'Old.',
    files: [`file:///queue/files/${key}`],
    keys: [key],
  }
  await write(join(dir, 'queue/manifest.json'), JSON.stringify({ version: 1, items: [item] }))
  await write(join(dir, 'queue/published.json'), JSON.stringify({ version: 1, items: { [published]: { media: '1', permalink: 'https://www.instagram.com/reel/OLD/' } } }))
  await write(join(dir, 'queue/files', key), 'old reel bytes')
  return dir
}

beforeEach(async () => {
  process.env.TZ = 'UTC'
  root = await mkdtemp(join(tmpdir(), 'studio-profiles-server-'))
  await page('spati')
  await page('auxio')
  const settings = (name: string, zone: string) => ({
    STUDIO_CONTENT: `${name}/content`,
    STUDIO_RENDERS: `${name}/renders`,
    STUDIO_QUEUE: `${name}/queue`,
    STUDIO_SCHEDULE_TIMES: '12:30',
    STUDIO_INSTAGRAM_ACCOUNT: `${name}.page`,
    STUDIO_TIMEZONE: zone,
  })
  await write(
    join(root, 'profiles.json'),
    JSON.stringify({
      profiles: [
        { id: 'spati', label: '@spati.page', settings: settings('spati', 'Europe/Rome') },
        { id: 'auxio', label: '@auxio.page', settings: settings('auxio', 'America/New_York') },
      ],
    }),
  )
  const profiles: StudioProfile[] = []
  for (const profile of profilesFromEnv({ STUDIO_PROFILES: join(root, 'profiles.json') }, '/')) {
    const { options } = await composePublishing(profile.env, profile.cwd, `/api/p/${profile.id}`)
    profiles.push({ id: profile.id, label: profile.label, publishing: options })
  }
  server = createStudioServer({ staticDir: root, profiles })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  if (timeZone === undefined) delete process.env.TZ
  else process.env.TZ = timeZone
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

const post = (path: string, body: unknown) =>
  fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const manifest = async (name: string) => JSON.parse(await readFile(join(root, name, 'queue/manifest.json'), 'utf8'))

describe('two profiles', () => {
  it('lists the profiles by id and label only', async () => {
    const response = await fetch(`${baseUrl}/api/profiles`)

    expect(await response.json()).toEqual({
      profiles: [
        { id: 'spati', label: '@spati.page' },
        { id: 'auxio', label: '@auxio.page' },
      ],
    })
  })

  it('schedule, move and record in one profile leave the other untouched', async () => {
    const before = await snapshot(join(root, 'auxio'))
    const auxioCalendar = await (await fetch(`${baseUrl}/api/p/auxio/calendar`)).json()

    const scheduled = await post('/api/p/spati/schedule', { post: reel, at: '2027-03-05T12:30:00+01:00' })
    expect(scheduled.status).toBe(200)
    const { item } = await scheduled.json()
    // Moving a queued post: unschedule it, then schedule it on another day.
    expect((await post('/api/p/spati/unschedule', { item: item.id })).status).toBe(200)
    const rescheduled = await post('/api/p/spati/schedule', { post: reel, at: '2027-03-06T12:30:00+01:00' })
    expect(rescheduled.status).toBe(200)
    // And the move route: one conditional write to another slot.
    const moved = await post('/api/p/spati/schedule/move', { item: (await rescheduled.json()).item.id, at: '2027-03-07T12:30:00+01:00' })
    expect(moved.status).toBe(200)
    expect((await post('/api/p/spati/publication/record', { item: published })).status).toBe(200)

    expect((await manifest('spati')).items.map((entry: { id: string; at: string }) => [entry.id, entry.at])).toEqual([
      [published, '2027-02-01T18:30:00+01:00'],
      ['2027-03-06-harbour-lights-reel', '2027-03-07T12:30:00+01:00'],
    ])
    expect(await readFile(join(root, 'spati/content/published/2027-02-01-old-reel/publication.json'), 'utf8')).toContain('spati.page')
    expect(await snapshot(join(root, 'auxio'))).toEqual(before)
    expect(await (await fetch(`${baseUrl}/api/p/auxio/calendar`)).json()).toEqual(auxioCalendar)
  })

  it("reads each profile's calendar, previews and time zone from its own folders", async () => {
    const spati = await (await fetch(`${baseUrl}/api/p/spati/calendar`)).json()
    const auxio = await (await fetch(`${baseUrl}/api/p/auxio/calendar`)).json()

    expect(spati.timeZone).toBe('Europe/Rome')
    expect(auxio.timeZone).toBe('America/New_York')
    const preview = (data: { posts: { id: string; preview?: string }[] }) => data.posts.find((entry) => entry.id === reel)?.preview
    expect(preview(spati)).toBe(`/api/p/spati/preview?id=${encodeURIComponent(reel)}`)
    expect(preview(auxio)).toBe(`/api/p/auxio/preview?id=${encodeURIComponent(reel)}`)
    expect(await (await fetch(`${baseUrl}${preview(spati)}`)).text()).toBe('spati cover')
    expect(await (await fetch(`${baseUrl}${preview(auxio)}`)).text()).toBe('auxio cover')
  })

  it("previews a post's media through its profile's prefix, and never serves another profile's files", async () => {
    const cf = 'approved/2027-03-05-harbour-lights'
    const media = async (id: string) => {
      const response = await fetch(`${baseUrl}/api/p/${id}/post-media?cf=${encodeURIComponent(cf)}&format=reel`)
      expect(response.status).toBe(200)
      const data = await response.json()
      return data.formats.find((entry: { format: string }) => entry.format === 'reel').video.url as string
    }
    const spatiReel = await media('spati')
    const auxioReel = await media('auxio')

    expect(spatiReel).toBe(`/api/p/spati/media?cf=${encodeURIComponent(cf)}&file=reel.mp4`)
    expect(auxioReel).toBe(`/api/p/auxio/media?cf=${encodeURIComponent(cf)}&file=reel.mp4`)
    expect(await (await fetch(`${baseUrl}${spatiReel}`)).text()).toBe('spati reel')
    expect(await (await fetch(`${baseUrl}${auxioReel}`)).text()).toBe('auxio reel')

    // A post only spati has: auxio does not serve it.
    await write(join(root, 'spati/content/approved/2027-04-01-spati-only/copy.json'), JSON.stringify({ name: 'Spati only', formats: ['reel'] }))
    await write(join(root, 'spati/renders/spati-only/reel.mp4'), 'spati only reel')
    expect((await fetch(`${baseUrl}/api/p/auxio/media?cf=${encodeURIComponent('approved/2027-04-01-spati-only')}&file=reel.mp4`)).status).toBe(404)
    // A folder that climbs out of auxio into spati still reads auxio's own render, never spati's.
    const climbing = await fetch(`${baseUrl}/api/p/auxio/media?cf=${encodeURIComponent(`../../spati/content/${cf}`)}&file=reel.mp4`)
    expect(await climbing.text()).not.toContain('spati')
    expect(await (await fetch(`${baseUrl}/api/p/spati/media?cf=${encodeURIComponent('approved/2027-04-01-spati-only')}&file=reel.mp4`)).text()).toBe(
      'spati only reel',
    )
  })

  it("suggests slots in each profile's own time zone", async () => {
    const slots = async (id: string) =>
      (await (await fetch(`${baseUrl}/api/p/${id}/schedule/slots?post=${encodeURIComponent(reel)}&from=2030-01-07`)).json()).slots
    expect(await slots('spati')).toContain('2030-01-07T12:30:00+01:00')
    expect(await slots('auxio')).toContain('2030-01-07T12:30:00-05:00')
  })

  it('answers no unknown profile and no route without a profile', async () => {
    expect((await fetch(`${baseUrl}/api/p/other/calendar`)).status).toBe(404)
    expect((await fetch(`${baseUrl}/api/calendar`)).status).toBe(404)
    expect((await post('/api/schedule', { post: reel, at: '2027-03-05T12:30:00+01:00' })).status).toBe(404)
    expect((await manifest('spati')).items).toHaveLength(1)
    expect((await manifest('auxio')).items).toHaveLength(1)
  })
})

describe("today's single-profile environment", () => {
  it('serves one profile at the routes it always had, and under its profile id', async () => {
    const dir = await page('legacy')
    const env = { STUDIO_CONTENT: join(dir, 'content'), STUDIO_RENDERS: join(dir, 'renders'), STUDIO_QUEUE: join(dir, 'queue'), STUDIO_INSTAGRAM_ACCOUNT: 'legacy.page' }
    const [profile] = profilesFromEnv(env, root)
    const { options } = await composePublishing(profile.env, profile.cwd)
    const legacy = createStudioServer({ staticDir: root, profiles: [{ id: profile.id, label: profile.label, publishing: options }] })
    await new Promise<void>((resolve) => legacy.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${(legacy.address() as AddressInfo).port}`
    try {
      expect(await (await fetch(`${url}/api/profiles`)).json()).toEqual({ profiles: [{ id: 'default', label: '@legacy.page' }] })
      const calendar = await (await fetch(`${url}/api/calendar`)).json()
      expect(calendar.posts.find((entry: { id: string }) => entry.id === reel)?.preview).toBe(`/api/preview?id=${encodeURIComponent(reel)}`)
      expect(calendar.timeZone).toBeUndefined()
      expect(await (await fetch(`${url}/api/p/default/calendar`)).json()).toEqual(calendar)
    } finally {
      await new Promise<void>((resolve) => legacy.close(() => resolve()))
    }
  })
})
