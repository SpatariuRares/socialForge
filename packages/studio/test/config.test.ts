import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { instagramConfigFromEnv, projectConfigFromEnv } from '../server/config'

describe('projectConfigFromEnv', () => {
  it('has no project when STUDIO_CONTENT is not set', () => {
    expect(projectConfigFromEnv({}, '/work')).toBeUndefined()
  })

  it('resolves the content folder against the working directory', () => {
    expect(projectConfigFromEnv({ STUDIO_CONTENT: 'my-page/content' }, '/work')).toEqual({
      contentDir: resolve('/work', 'my-page/content'),
      states: {},
    })
  })

  it('reads renamed state folders', () => {
    const config = projectConfigFromEnv(
      { STUDIO_CONTENT: '/page/content', STUDIO_STATE_PUBLISHED: 'pubblicati', STUDIO_STATE_DRAFTS: 'bozze' },
      '/work',
    )
    expect(config).toEqual({ contentDir: resolve('/page/content'), states: { published: 'pubblicati', drafts: 'bozze' } })
  })
})

describe('instagramConfigFromEnv', () => {
  it('skips the Instagram source without a token', () => {
    expect(instagramConfigFromEnv({})).toBeUndefined()
    expect(instagramConfigFromEnv({ STUDIO_INSTAGRAM_TOKEN: '  ' })).toBeUndefined()
  })

  it('reads the token and the time zone of the days', () => {
    expect(instagramConfigFromEnv({ STUDIO_INSTAGRAM_TOKEN: 'abc', STUDIO_TIMEZONE: 'Europe/Rome' })).toEqual({
      token: 'abc',
      timeZone: 'Europe/Rome',
    })
    expect(instagramConfigFromEnv({ STUDIO_INSTAGRAM_TOKEN: 'abc' })).toEqual({ token: 'abc' })
  })
})
