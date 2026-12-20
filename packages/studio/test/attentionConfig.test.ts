import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { attentionConfigFromEnv } from '../server/publishing/attention/config'

describe('attentionConfigFromEnv', () => {
  it('checks links in the dated folders and the renders folder, and names the published folders', () => {
    const datedFolders = [
      { label: 'out/next', dir: '/work/out/next', kind: 'reel' as const },
      { label: 'out/done', dir: '/work/out/done', kind: 'reel' as const, state: 'published' as const },
    ]
    expect(attentionConfigFromEnv({ STUDIO_RENDERS: ' renders ' }, '/work', datedFolders)).toEqual({
      publishedFolders: ['out/done'],
      linkFolders: [
        { label: 'out/next', dir: '/work/out/next' },
        { label: 'out/done', dir: '/work/out/done' },
        { label: 'renders', dir: resolve('/work', 'renders') },
      ],
    })
  })

  it('checks no renders folder when STUDIO_RENDERS is not set', () => {
    expect(attentionConfigFromEnv({}, '/work', [])).toEqual({ publishedFolders: [], linkFolders: [] })
  })
})
