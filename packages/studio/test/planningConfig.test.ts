import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { planningConfigFromEnv } from '../server/publishing/planning/config'

const env = {
  STUDIO_CONTENT: 'content', STUDIO_RENDERS: '.reelforge-renders',
  STUDIO_DATED_FOLDERS: 'reel=out/reel/programmati,carousel=out/caroselli/programmati',
  STUDIO_DRAFT_FOLDERS: 'reel=out/reel/bozze,carousel=out/caroselli/bozze',
}

describe('local planning configuration', () => {
  it('turns editing on whenever there is a project, with no setting to ask for it', () => {
    expect(planningConfigFromEnv({}, '/page')).toBeUndefined()
    expect(planningConfigFromEnv({ STUDIO_RENDERS: '.reelforge-renders' }, '/page')).toBeUndefined()
    expect(planningConfigFromEnv({ STUDIO_CONTENT: 'content' }, '/page')?.project.contentDir).toBe(resolve('/page/content'))
  })

  it('maps both formats independently', () => {
    const config = planningConfigFromEnv(env, '/page')
    expect(config?.project.contentDir).toBe(resolve('/page/content'))
    expect(config?.rendersDir).toBe(resolve('/page/.reelforge-renders'))
    expect(config?.datedFolders.map((f) => [f.kind, f.dir])).toEqual([
      ['reel', resolve('/page/out/reel/programmati')], ['carousel', resolve('/page/out/caroselli/programmati')],
    ])
    expect(config?.draftFolders.map((f) => [f.kind, f.dir])).toEqual([
      ['reel', resolve('/page/out/reel/bozze')], ['carousel', resolve('/page/out/caroselli/bozze')],
    ])
    expect(() => planningConfigFromEnv({ ...env, STUDIO_DRAFT_FOLDERS: 'reel:published=published' }, '/page')).toThrow('STUDIO_DRAFT_FOLDERS')
  })
})
