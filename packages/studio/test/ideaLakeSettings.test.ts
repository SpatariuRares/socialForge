import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OpenedStore } from '../server/credentials/store'
import { startStudio, type StartedStudio } from '../server/studio'

let root: string
let vault: string
let studio: StartedStudio | undefined
const openStore = async (): Promise<OpenedStore> => ({ available: false, name: 'Test store', reason: 'not in tests' })

async function listen(env: NodeJS.ProcessEnv) {
  studio = await startStudio({ env, cwd: root, staticDir: root, openStore, home: root })
  await new Promise<void>((resolve) => studio!.server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(studio.server.address() as AddressInfo).port}`
  const call = async (path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: response.status, body: await response.json() }
  }
  return call
}
async function stop() {
  if (studio) await new Promise<void>((resolve) => studio!.server.close(() => resolve()))
  studio = undefined
}

/** The Idea Lake paths of a vault laid out like the Spati one. */
const paths = () => ({
  vault,
  ideas: join(vault, 'Page/Idee'),
  reelScripts: join(vault, 'Page/Reel/Copioni'),
  reelScheduled: join(vault, 'Page/Reel/Programmati'),
  reelPublished: join(vault, 'Page/Reel/Pubblicati'),
  carouselScripts: join(vault, 'Page/Caroselli/Copioni'),
  carouselScheduled: join(vault, 'Page/Caroselli/Programmati'),
  carouselPublished: join(vault, 'Page/Caroselli/Pubblicati'),
  reelTemplate: join(vault, 'Templates/Page - Video breve.md'),
  carouselTemplate: join(vault, 'Templates/Page - Carosello.md'),
})
const profile = (ideaLake?: Record<string, string>) => ({
  handle: 'spat.i00',
  timeZone: 'Europe/Rome',
  project: join(root, 'page'),
  folders: { content: join(root, 'page/content') },
  ...(ideaLake && { ideaLake }),
})

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-lake-settings-')))
  vault = join(root, 'vault')
  await mkdir(join(root, 'page/content/approved/2027-03-05-harbour-lights'), { recursive: true })
  await writeFile(join(root, 'page/content/approved/2027-03-05-harbour-lights/copy.json'), JSON.stringify({ name: 'Harbour lights', formats: ['reel'] }))
  for (const folder of ['Page/Idee/Modelli', 'Page/Reel/Copioni', 'Page/Reel/Programmati', 'Page/Reel/Pubblicati', 'Page/Caroselli/Copioni', 'Page/Caroselli/Programmati', 'Page/Caroselli/Pubblicati', 'Templates']) {
    await mkdir(join(vault, folder), { recursive: true })
  }
  await writeFile(join(vault, 'Templates/Page - Video breve.md'), '---\ntipo: copione\n---\n')
  await writeFile(join(vault, 'Templates/Page - Carosello.md'), '---\ntipo: copione\n---\n')
  await writeFile(join(vault, 'Page/Idee/Modelli/Idea - Harbour lights.md'), '---\ntipo: idea\nstato: Idea\ntemi: Modelli\nreelforge: harbour-lights\n---\n# Harbour lights\n')
})
afterEach(async () => {
  await stop()
  await rm(root, { recursive: true, force: true })
})

describe('the Idea Lake paths of a profile set up in Studio', () => {
  it('are saved with the profile, kept across a restart and served for that profile', async () => {
    const call = await listen({ STUDIO_APP_DATA: join(root, 'app-data') })

    const saved = await call('/api/setup/profiles', profile(paths()))
    expect(saved.status).toBe(200)
    expect(saved.body.profiles[0].ideaLake).toEqual(paths())
    expect((await call('/api/p/spat-i00/ideas/paths')).body).toEqual({ paths: paths() })
    expect(JSON.parse(await readFile(join(root, 'app-data/profiles.json'), 'utf8')).profiles[0].ideaLake).toEqual(paths())

    await stop()
    const again = await listen({ STUDIO_APP_DATA: join(root, 'app-data') })
    expect((await again('/api/p/spat-i00/ideas/paths')).body).toEqual({ paths: paths() })
  })

  it('give the posts their themes from the ideas folder, as STUDIO_IDEAS does', async () => {
    const call = await listen({ STUDIO_APP_DATA: join(root, 'app-data') })
    await call('/api/setup/profiles', profile({ ideas: paths().ideas }))

    const calendar = (await call('/api/p/spat-i00/calendar')).body
    expect(calendar.posts.find((post: { name: string }) => post.name === 'Harbour lights').themes).toEqual(['Modelli'])
  })

  it('are optional: a profile without them has none', async () => {
    const call = await listen({ STUDIO_APP_DATA: join(root, 'app-data') })
    await call('/api/setup/profiles', profile())
    expect((await call('/api/p/spat-i00/ideas/paths')).body).toEqual({ paths: {} })
  })

  it('refuse a folder or a file that is not there, naming the field, and keep nothing', async () => {
    const call = await listen({ STUDIO_APP_DATA: join(root, 'app-data') })
    const missing = join(vault, 'Page/Reel/Gone')

    expect(await call('/api/setup/profiles', profile({ ...paths(), reelScripts: missing }))).toEqual({ status: 422, body: { error: `Reel scripts folder not found: ${missing}` } })
    expect(await call('/api/setup/profiles', profile({ ...paths(), carouselTemplate: join(vault, 'Templates/Nope.md') }))).toEqual({
      status: 422,
      body: { error: `Carousel template file not found: ${join(vault, 'Templates/Nope.md')}` },
    })
    expect(await call('/api/setup/profiles', profile({ vault: 'vault' }))).toEqual({ status: 422, body: { error: 'Vault: choose an absolute path' } })
    expect((await call('/api/setup')).body.profiles).toEqual([])
  })
})

describe('the ideas variables Studio is started with, for profiles set up in Studio', () => {
  it('are offered as the Idea Lake defaults of the setup, absolute, and leave the profiles to Studio', async () => {
    const call = await listen({ STUDIO_APP_DATA: join(root, 'app-data'), STUDIO_IDEAS: 'vault/Page/Idee', STUDIO_IDEAS_VAULT: vault, STUDIO_IDEAS_REEL_SCRIPTS: join(vault, 'Page/Reel/Copioni') })

    const setup = (await call('/api/setup')).body
    expect(setup.managed).toBe('studio')
    expect(setup.ideaLakeDefaults).toEqual({ vault, ideas: join(vault, 'Page/Idee'), reelScripts: join(vault, 'Page/Reel/Copioni') })
  })

  it('are none without them', async () => {
    const call = await listen({ STUDIO_APP_DATA: join(root, 'app-data') })
    expect((await call('/api/setup')).body.ideaLakeDefaults).toEqual({})
  })
})

describe('the Idea Lake paths of an environment setup', () => {
  it('with only the ideas variables, has the ideas folder and keeps its themes', async () => {
    const call = await listen({ STUDIO_CONTENT: 'page/content', STUDIO_IDEAS: 'vault/Page/Idee' })

    expect((await call('/api/ideas/paths')).body).toEqual({ paths: { ideas: paths().ideas } })
    const calendar = (await call('/api/calendar')).body
    expect(calendar.posts.find((post: { name: string }) => post.name === 'Harbour lights').themes).toEqual(['Modelli'])
  })

  it('reads the other paths from their own variables, per profile', async () => {
    await writeFile(
      join(root, 'profiles.json'),
      JSON.stringify({
        profiles: [
          { id: 'spati', label: '@spat.i00', settings: { STUDIO_CONTENT: 'page/content', STUDIO_IDEAS: 'vault/Page/Idee', STUDIO_IDEAS_VAULT: 'vault', STUDIO_IDEAS_REEL_TEMPLATE: 'vault/Templates/Page - Video breve.md' } },
          { id: 'auxio', label: '@auxio.it', settings: { STUDIO_CONTENT: 'page/content' } },
        ],
      }),
    )
    const call = await listen({ STUDIO_PROFILES: 'profiles.json' })

    expect((await call('/api/p/spati/ideas/paths')).body).toEqual({ paths: { vault, ideas: paths().ideas, reelTemplate: paths().reelTemplate } })
    expect((await call('/api/p/auxio/ideas/paths')).body).toEqual({ paths: {} })
  })

  it('an ideas file is not an ideas folder: the themes still come from it, the Idea Lake has no folder', async () => {
    await writeFile(join(root, 'Ideas.md'), '# Ideas\n')
    const call = await listen({ STUDIO_CONTENT: 'page/content', STUDIO_IDEAS: 'Ideas.md' })
    expect((await call('/api/ideas/paths')).body).toEqual({ paths: {} })
  })
})
