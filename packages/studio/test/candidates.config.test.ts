import { describe, expect, it } from 'vitest'
import { candidatesConfigFromEnv } from '../server/publishing/candidates'

describe('candidatesConfigFromEnv', () => {
  it('reads the ReelForge renders folder relative to the working directory', () => {
    expect(candidatesConfigFromEnv({ STUDIO_RENDERS: 'out/renders' }, '/work/page')).toEqual({
      rendersDir: '/work/page/out/renders',
    })
  })

  it('has no renders folder when the variable is unset or blank', () => {
    expect(candidatesConfigFromEnv({}, '/work/page')).toEqual({})
    expect(candidatesConfigFromEnv({ STUDIO_RENDERS: '  ' }, '/work/page')).toEqual({})
  })
})
