import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { datedFoldersFromEnv } from '../server/publishing/config'

describe('datedFoldersFromEnv', () => {
  it('has no dated folders when STUDIO_DATED_FOLDERS is not set', () => {
    expect(datedFoldersFromEnv({}, '/work')).toEqual([])
  })

  it('reads a comma-separated list of <format>=<folder>, resolved against the working directory', () => {
    expect(
      datedFoldersFromEnv({ STUDIO_DATED_FOLDERS: 'reel=out/reels/scheduled, carousel=/page/out/carousels/planned' }, '/work'),
    ).toEqual([
      { label: 'scheduled', dir: resolve('/work', 'out/reels/scheduled'), kind: 'reel' },
      { label: 'planned', dir: resolve('/page/out/carousels/planned'), kind: 'carousel' },
    ])
  })

  it('names each folder by its own name, never by its absolute path', () => {
    const [folder] = datedFoldersFromEnv({ STUDIO_DATED_FOLDERS: 'reel=/home/someone/page/out/scheduled-reels' }, '/work')
    expect(folder.label).toBe('scheduled-reels')
  })

  it('adds parent folders to the name only to tell two folders with the same name apart', () => {
    const folders = datedFoldersFromEnv(
      { STUDIO_DATED_FOLDERS: 'reel=/page/out/reels/scheduled,carousel=/page/out/carousels/scheduled,image=/page/out/images' },
      '/work',
    )
    expect(folders.map((folder) => folder.label)).toEqual(['reels/scheduled', 'carousels/scheduled', 'images'])
  })

  it('refuses an entry without a known format', () => {
    expect(() => datedFoldersFromEnv({ STUDIO_DATED_FOLDERS: 'out/reels/scheduled' }, '/work')).toThrow(
      'STUDIO_DATED_FOLDERS: "out/reels/scheduled" must be <format>=<folder>, with format one of reel, carousel, image',
    )
    expect(() => datedFoldersFromEnv({ STUDIO_DATED_FOLDERS: 'story=out/x' }, '/work')).toThrow(/story=out\/x/)
  })
})
