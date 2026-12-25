import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import type { AnalyticsConfig } from '../server/analytics/insights'

let server: Server | undefined
const dirs: string[] = []

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

const reading = (views: number) => ({ at: '2026-12-01T00:00:00Z', age_days: 7, metrics: { views } })
const reel = (published: string, readings: Record<string, unknown>) => ({ reel: { id: '1', published, readings } })

async function start(analytics: (contentDir: string) => AnalyticsConfig): Promise<string> {
  const staticDir = await mkdtemp(join(tmpdir(), 'studio-static-'))
  const contentDir = await mkdtemp(join(tmpdir(), 'studio-weekly-'))
  dirs.push(staticDir, contentDir)
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>Studio</title>')
  const files: Record<string, unknown> = {
    'published/old-1': reel('2026-12-01T12:00:00+01:00', { '7': reading(100) }),
    'published/old-2': reel('2026-12-02T12:00:00+01:00', { '2': reading(10), '7': reading(200) }),
    'published/old-3': reel('2026-12-03T12:00:00+01:00', { '7': reading(300) }),
    'published/week': reel('2026-12-15T12:00:00+01:00', { '7': reading(500) }),
  }
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(contentDir, path), { recursive: true })
    await writeFile(join(contentDir, path, 'insights.json'), JSON.stringify(content))
  }
  server = createStudioServer({ staticDir, analytics: analytics(contentDir) })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

describe('GET /api/analytics/week', () => {
  it('answers the report of the week asked for, with its brief for an AI model', async () => {
    const base = await start((contentDir) => ({ contentDir, timeZone: 'Europe/Rome', handle: 'spat.i00' }))

    const response = await fetch(`${base}/api/analytics/week?week=2026-12-17`)

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.configured).toBe(true)
    expect(body.report.week).toEqual({ start: '2026-12-14', end: '2026-12-20' })
    expect(body.report.rows).toHaveLength(1)
    expect(body.report.rows[0]).toMatchObject({ path: 'published/week', day: 7, baseline: 3, metrics: { views: { value: 500, median: 200, ratio: 2.5 } } })
    expect(body.brief).toContain('# Weekly report: @spat.i00, 2026-12-14 to 2026-12-20')
  })

  it('opens on the last full week without one', async () => {
    const base = await start((contentDir) => ({ contentDir, timeZone: 'Europe/Rome', today: () => '2026-12-23' }))

    const body = await (await fetch(`${base}/api/analytics/week`)).json()

    expect(body.report.week).toEqual({ start: '2026-12-14', end: '2026-12-20' })
  })

  it('refuses a week that is not a date', async () => {
    const base = await start((contentDir) => ({ contentDir }))

    const response = await fetch(`${base}/api/analytics/week?week=2026-13-40`)

    expect(response.status).toBe(400)
    expect((await response.json()).error).toMatch(/YYYY-MM-DD/)
  })
})
