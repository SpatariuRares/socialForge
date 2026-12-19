import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { projectConfigFromEnv, queueConfigFromEnv } from '../server/config'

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

describe('queueConfigFromEnv', () => {
  it('has no queue when STUDIO_QUEUE is not set', () => {
    expect(queueConfigFromEnv({ STUDIO_QUEUE: ' ' }, '/work')).toBeUndefined()
  })

  it('resolves the queue folder against the working directory', () => {
    expect(queueConfigFromEnv({ STUDIO_QUEUE: 'my-page/queue' }, '/work')).toEqual({ dir: resolve('/work', 'my-page/queue') })
  })
})
