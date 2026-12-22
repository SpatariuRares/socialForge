// The presenter of the brand pack (the library tests of tests/test_presenter.py of ReelForge;
// dressing a project and staging the page are not part of this package).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PresenterError } from '../../../src/reel/presenter/errors.ts'
import { wardrobe } from '../../../src/reel/presenter/presenter.ts'
import { presenterIn, temporary } from './helpers.ts'

const tmp = temporary()

describe('DressTest', () => {
  it('test_an_outfit_without_a_pose_stops_the_build', () => {
    const outfits = join(tmp.path, 'presentatrice')
    mkdirSync(join(outfits, 'formale'), { recursive: true })
    writeFileSync(join(outfits, 'formale/ciao.png'), '')
    const call = () => wardrobe(presenterIn(outfits), 'formale', ['ciao', 'festeggia'], tmp.path)
    expect(call).toThrow(PresenterError)
    expect(call).toThrow('without the poses festeggia')
  })

  it('the wardrobe is the outfit folder, absolute, and the poses', () => {
    const outfits = join(tmp.path, 'presentatrice')
    mkdirSync(join(outfits, 'base'), { recursive: true })
    writeFileSync(join(outfits, 'base/ciao.png'), '')
    expect(wardrobe(presenterIn('presentatrice'), 'base', ['ciao'], tmp.path)).toEqual({ folder: join(outfits, 'base'), poses: ['ciao'] })
  })
})
