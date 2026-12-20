import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OpenedStore } from '../server/credentials/store'
import { startStudio, type StartedStudio } from '../server/studio'

let root: string
let studio: StartedStudio | undefined
let opened: number
const openStore = async (): Promise<OpenedStore> => {
  opened++
  return { available: false, name: 'Test store', reason: 'not in tests' }
}

async function listen(env: NodeJS.ProcessEnv) {
  studio = await startStudio({ env, cwd: root, staticDir: root, openStore, home: root })
  await new Promise<void>((resolve) => studio!.server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(studio.server.address() as AddressInfo).port}`
  return async (path: string) => (await fetch(`${base}${path}`)).json()
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'studio-start-')))
  opened = 0
  await mkdir(join(root, 'page/content/approved/2027-03-05-harbour-lights'), { recursive: true })
  await writeFile(join(root, 'page/content/approved/2027-03-05-harbour-lights/copy.json'), JSON.stringify({ name: 'Harbour lights', formats: ['reel'] }))
})
afterEach(async () => {
  if (studio) await new Promise<void>((resolve) => studio!.server.close(() => resolve()))
  studio = undefined
  await rm(root, { recursive: true, force: true })
})

describe('starting Studio', () => {
  it('with no settings, reads the app data folder: no profile yet, setup to do', async () => {
    const get = await listen({ STUDIO_APP_DATA: join(root, 'app-data') })

    expect(await get('/api/setup')).toMatchObject({ managed: 'studio', file: join(root, 'app-data', 'profiles.json'), profiles: [] })
    expect(await get('/api/profiles')).toEqual({ profiles: [] })
    expect(studio!.source).toContain('none yet')
    expect(opened).toBe(0)
  })

  it('an environment setup keeps loading as one profile, editing on, and is not changed from Studio', async () => {
    const get = await listen({ STUDIO_CONTENT: 'page/content', STUDIO_APP_DATA: join(root, 'app-data') })

    expect(await get('/api/profiles')).toEqual({ profiles: [{ id: 'default', label: 'Studio' }] })
    const calendar = await get('/api/calendar')
    expect(calendar.planning).toBeDefined()
    expect(calendar.posts.map((post: { name: string }) => post.name)).toEqual(['Harbour lights'])
    expect(await get('/api/setup')).toMatchObject({ managed: 'env', profiles: [] })
  })

  it('a STUDIO_PROFILES file keeps loading its profiles', async () => {
    await writeFile(join(root, 'profiles.json'), JSON.stringify({ profiles: [{ id: 'spati', label: '@spat.i00', settings: { STUDIO_CONTENT: 'page/content' } }] }))
    const get = await listen({ STUDIO_PROFILES: 'profiles.json' })

    expect(await get('/api/profiles')).toEqual({ profiles: [{ id: 'spati', label: '@spat.i00' }] })
    expect((await get('/api/p/spati/calendar')).posts).toHaveLength(1)
    expect(studio!.source).toBe('Profiles from STUDIO_PROFILES (profiles.json)')
  })
})
