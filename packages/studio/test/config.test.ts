import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { instagramConfigFromEnv, projectConfigFromEnv, queueConfigFromEnv, sameThemeConfigFromEnv } from '../server/publishing/config'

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

describe('sameThemeConfigFromEnv', () => {
  it('has no same-theme signal when STUDIO_IDEAS is not set', () => {
    expect(sameThemeConfigFromEnv({}, '/work')).toBeUndefined()
  })

  it('resolves the ideas file and defaults the threshold to 3 days', () => {
    expect(sameThemeConfigFromEnv({ STUDIO_IDEAS: 'notes/Ideas.md' }, '/work')).toEqual({
      ideasFile: resolve('/work', 'notes/Ideas.md'),
      days: 3,
    })
  })

  it('reads the threshold from STUDIO_SAME_THEME_DAYS', () => {
    expect(sameThemeConfigFromEnv({ STUDIO_IDEAS: '/Ideas.md', STUDIO_SAME_THEME_DAYS: '5' }, '/work')?.days).toBe(5)
  })

  it('rejects a threshold that is not a positive whole number', () => {
    expect(() => sameThemeConfigFromEnv({ STUDIO_IDEAS: '/Ideas.md', STUDIO_SAME_THEME_DAYS: 'two' }, '/work')).toThrow(
      'STUDIO_SAME_THEME_DAYS must be a whole number of 1 or more, got "two"',
    )
  })

  it('reads the themes to ignore from STUDIO_IDEAS_IGNORE, comma-separated', () => {
    expect(sameThemeConfigFromEnv({ STUDIO_IDEAS: '/vault', STUDIO_IDEAS_IGNORE: ' page, idea ,,' }, '/work')?.ignore).toEqual([
      'page',
      'idea',
    ])
  })
})

describe('queueConfigFromEnv', () => {
  it('has no queue when STUDIO_QUEUE is not set', () => {
    expect(queueConfigFromEnv({ STUDIO_QUEUE: ' ' }, '/work')).toBeUndefined()
  })

  it('resolves the queue folder against the working directory', () => {
    expect(queueConfigFromEnv({ STUDIO_QUEUE: 'my-page/queue' }, '/work')).toEqual({ dir: resolve('/work', 'my-page/queue') })
  })
})
