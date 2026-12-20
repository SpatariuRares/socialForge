import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'
import { mergeCalendars } from '../server/publishing/calendar'
import { datedFoldersFromEnv, projectConfigFromEnv } from '../server/publishing/config'
import { readProjectCalendar } from '../server/publishing/project'
import { readDatedFolders } from '../server/publishing/sources/datedFolders'
import { withSignals } from '../server/publishing/signals'
import { withCandidates } from '../server/publishing/candidates'
import { withPostDetails } from '../server/publishing/details'
import { withAttention } from '../server/publishing/attention'
import { attentionConfigFromEnv } from '../server/publishing/attention/config'
import { needsSymlinks } from './symlinks'

let scratch: string
let server: Server

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-api-paths-'))
})

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

async function folder(path: string, files: Record<string, string> = {}) {
  await mkdir(join(scratch, path), { recursive: true })
  for (const [name, text] of Object.entries(files)) await writeFile(join(scratch, path, name), text)
}

describe('paths in the API', () => {
  it('never contain the absolute prefix of the configured folders', async (context) => {
    needsSymlinks(context)
    const copy = (name: string) => JSON.stringify({ name, formats: ['carousel'] })
    await folder('page/content/drafts/2026-12-21-first', { 'copy.json': copy('First') })
    await folder('page/content/drafts/2026-13-40-bad', { 'copy.json': copy('Bad') })
    await folder('page/content/approved/undated-idea', { 'copy.json': copy('Idea') })
    await folder('page/out/reels/scheduled/2026-12-22-second')
    await folder('page/out/reels/scheduled/2026-1-5-wrong')
    await folder('page/out/carousels/scheduled/2026-12-21-first')
    const env = {
      STUDIO_CONTENT: join(scratch, 'page/content'),
      STUDIO_DATED_FOLDERS: [
        `reel=${join(scratch, 'page/out/reels/scheduled')}`,
        `carousel=${join(scratch, 'page/out/carousels/scheduled')}`,
        `image=${join(scratch, 'page/out/missing')}`,
      ].join(','),
      STUDIO_RENDERS: join(scratch, 'page/renders'),
    }
    const project = projectConfigFromEnv(env, '/elsewhere')!
    const folders = datedFoldersFromEnv(env, '/elsewhere')
    await folder('page/renders/first', { 'post-1.jpg': 'jpeg', 'caption.txt': 'A caption' })
    const merged = mergeCalendars([() => readProjectCalendar(project), () => readDatedFolders(folders)])
    await symlink(join(scratch, 'page/out/gone'), join(scratch, 'page/renders/broken'), 'dir')
    const attention = withAttention(merged, attentionConfigFromEnv(env, '/elsewhere', folders))
    const known = withPostDetails(attention, { ...project, rendersDir: join(scratch, 'page/renders'), datedFolders: folders })
    const loadCalendar = withCandidates(withSignals(known, { postsPerDay: 1, reelQuota: 2, today: () => '2026-12-19' }), project)

    server = createStudioServer({ staticDir: scratch, loadCalendar })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const text = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/calendar`)).text()

    expect(text).not.toContain(scratch)
    const body = JSON.parse(text)
    expect(body.posts.map((post: { cf: string }) => post.cf)).toEqual([
      'drafts/2026-12-21-first',
      'reels/scheduled/2026-12-22-second',
    ])
    expect(body.posts[0].preview).toBe(`/api/preview?id=${encodeURIComponent('drafts/2026-12-21-first#carousel')}`)
    expect(body.posts[0].alsoIn).toEqual([{ dateSource: 'folder', cf: 'carousels/scheduled/2026-12-21-first' }])
    expect(body.attention.map((item: { path?: string }) => item.path).filter(Boolean)).toContain('renders/broken')
    expect(body.problems.map((problem: { path: string }) => problem.path).sort()).toEqual([
      'drafts/2026-13-40-bad',
      'missing',
      'reels/scheduled/2026-1-5-wrong',
    ])
  })
})
