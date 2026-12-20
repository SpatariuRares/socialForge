import { describe, expect, it } from 'vitest'
import { planningConfigFromEnv } from '../server/publishing/planning/config'

const env = {
  STUDIO_CONTENT: 'content', STUDIO_RENDERS: '.reelforge-renders',
  STUDIO_DATED_FOLDERS: 'reel=out/reel/programmati,carousel=out/caroselli/programmati',
  STUDIO_DRAFT_FOLDERS: 'reel=out/reel/bozze,carousel=out/caroselli/bozze',
}

describe('local planning configuration', () => {
  it('only enables explicitly requested editing and maps both formats independently', () => {
    expect(planningConfigFromEnv(env, '/page')).toBeUndefined()
    const config = planningConfigFromEnv({ ...env, STUDIO_EDIT_PLAN: '1' }, '/page')
    expect(config?.project.contentDir).toBe('/page/content')
    expect(config?.rendersDir).toBe('/page/.reelforge-renders')
    expect(config?.datedFolders.map((f) => [f.kind, f.dir])).toEqual([
      ['reel', '/page/out/reel/programmati'], ['carousel', '/page/out/caroselli/programmati'],
    ])
    expect(config?.draftFolders.map((f) => [f.kind, f.dir])).toEqual([
      ['reel', '/page/out/reel/bozze'], ['carousel', '/page/out/caroselli/bozze'],
    ])
    expect(() => planningConfigFromEnv({ STUDIO_EDIT_PLAN: '1' }, '/page')).toThrow('STUDIO_CONTENT')
    expect(() => planningConfigFromEnv({ ...env, STUDIO_EDIT_PLAN: '1', STUDIO_DRAFT_FOLDERS: 'reel:published=published' }, '/page')).toThrow('STUDIO_DRAFT_FOLDERS')
  })
})
