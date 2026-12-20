import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { profilesFromEnv } from '../server/profiles'

let scratch: string

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-profiles-'))
})

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true })
})

async function profilesFile(content: unknown): Promise<string> {
  const path = join(scratch, 'profiles.json')
  await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content))
  return path
}

describe('profilesFromEnv', () => {
  it("loads today's single-profile environment as one profile, unchanged", () => {
    const env = { STUDIO_CONTENT: 'page/content', STUDIO_INSTAGRAM_ACCOUNT: 'example.page', STUDIO_R2_SECRET_ACCESS_KEY: 'secret', PORT: '4400' }

    expect(profilesFromEnv(env, '/work')).toEqual([{ id: 'default', label: '@example.page', env, cwd: '/work' }])
    expect(profilesFromEnv({}, '/work')).toEqual([{ id: 'default', label: 'Studio', env: {}, cwd: '/work' }])
  })

  it('reads the profiles of STUDIO_PROFILES, relative paths against the file, each with its own settings only', async () => {
    await profilesFile({
      profiles: [
        { id: 'spati', label: '@spat.i00', settings: { STUDIO_CONTENT: 'spati/content', STUDIO_TIMEZONE: 'Europe/Rome' } },
        { id: 'auxio', settings: { STUDIO_CONTENT: 'auxio/content' } },
      ],
    })
    const env = { STUDIO_PROFILES: 'profiles.json', STUDIO_CONTENT: '/legacy/content', PORT: '4400' }

    expect(profilesFromEnv(env, scratch)).toEqual([
      { id: 'spati', label: '@spat.i00', env: { STUDIO_CONTENT: 'spati/content', STUDIO_TIMEZONE: 'Europe/Rome' }, cwd: scratch },
      { id: 'auxio', label: 'auxio', env: { STUDIO_CONTENT: 'auxio/content' }, cwd: scratch },
    ])
  })

  it("takes each profile's secrets from the environment, under the profile's own names", async () => {
    await profilesFile({ profiles: [{ id: 'spati', settings: {} }, { id: 'auxio-it', settings: {} }] })
    const env = {
      STUDIO_PROFILES: join(scratch, 'profiles.json'),
      STUDIO_R2_ACCESS_KEY_ID: 'shared id',
      STUDIO_R2_ACCESS_KEY_ID_SPATI: 'spati id',
      STUDIO_R2_SECRET_ACCESS_KEY_SPATI: 'spati secret',
      STUDIO_INSTAGRAM_TOKEN_AUXIO_IT: 'auxio token',
    }

    const [spati, auxio] = profilesFromEnv(env, '/elsewhere')
    expect(spati.env).toEqual({ STUDIO_R2_ACCESS_KEY_ID: 'spati id', STUDIO_R2_SECRET_ACCESS_KEY: 'spati secret' })
    expect(auxio.env).toEqual({ STUDIO_INSTAGRAM_TOKEN: 'auxio token' })
  })

  it('refuses a profiles file it cannot use, naming the problem', async () => {
    const read = async (content: unknown) => {
      await profilesFile(content)
      return () => profilesFromEnv({ STUDIO_PROFILES: 'profiles.json' }, scratch)
    }
    expect(() => profilesFromEnv({ STUDIO_PROFILES: 'missing.json' }, scratch)).toThrow(`STUDIO_PROFILES: cannot read ${join(scratch, 'missing.json')}`)
    expect(await read('{ not json')).toThrow('STUDIO_PROFILES: profiles.json is not valid JSON')
    expect(await read({ profiles: [] })).toThrow('STUDIO_PROFILES: profiles.json lists no profile')
    expect(await read({ profiles: [{ id: 'Spati Page', settings: {} }] })).toThrow(
      'STUDIO_PROFILES: "Spati Page" is not a profile id (lowercase letters, digits, - and _)',
    )
    expect(await read({ profiles: [{ id: 'spati', settings: {} }, { id: 'spati', settings: {} }] })).toThrow('STUDIO_PROFILES: two profiles are called spati')
    expect(await read({ profiles: [{ id: 'spati', settings: { PORT: '4400' } }] })).toThrow(
      'STUDIO_PROFILES: profile spati: PORT is not a Studio setting (STUDIO_*)',
    )
    expect(await read({ profiles: [{ id: 'spati', settings: { STUDIO_EDIT_PLAN: 1 } }] })).toThrow(
      'STUDIO_PROFILES: profile spati: STUDIO_EDIT_PLAN must be a string',
    )
    expect(await read({ profiles: [{ id: 'spati', settings: { STUDIO_R2_SECRET_ACCESS_KEY: 'key' } }] })).toThrow(
      'STUDIO_PROFILES: profile spati: keep STUDIO_R2_SECRET_ACCESS_KEY out of the profiles file, set STUDIO_R2_SECRET_ACCESS_KEY_SPATI in the environment',
    )
  })
})
