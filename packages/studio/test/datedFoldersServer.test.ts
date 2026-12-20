import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { mergeCalendars } from '../server/publishing/calendar'
import { readProjectCalendar } from '../server/publishing/project'
import { readDatedFolders } from '../server/publishing/sources/datedFolders'
import { exampleContentDir } from './contract'

let scratch: string
let server: Server

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-dated-server-'))
})

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('Studio server with dated folders', () => {
  it('serves project posts, dated posts and their problems from the calendar endpoint', async () => {
    const scheduled = join(scratch, 'scheduled')
    await mkdir(join(scheduled, '2026-12-28-year-review'), { recursive: true })
    await mkdir(join(scheduled, '2026-1-5-x'), { recursive: true })
    const folders = [{ label: 'scheduled', dir: scheduled, kind: 'reel' as const }]

    server = createStudioServer({
      staticDir: scratch,
      loadCalendar: mergeCalendars([
        () => readProjectCalendar({ contentDir: exampleContentDir }),
        () => readDatedFolders(folders),
      ]),
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/calendar`)
    const body = await response.json()

    expect(body.posts.map((post: { cf: string; date: string; state: string }) => [post.cf, post.date, post.state])).toEqual([
      ['published/2026-12-20-example-image', '2026-12-20', 'published'],
      ['approved/2026-12-22-example-reel', '2026-12-22', 'planned'],
      ['drafts/2026-12-23-example-carousel', '2026-12-23', 'planned'],
      ['scheduled/2026-12-28-year-review', '2026-12-28', 'planned'],
    ])
    expect(body.problems).toEqual([
      { source: 'dated-folders', path: 'scheduled/2026-1-5-x', message: 'name does not start with a YYYY-MM-DD- date prefix' },
    ])
  })
})
