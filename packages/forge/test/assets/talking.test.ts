// The talking poses and the talking data of a scene, moved here from packages/presenter and
// packages/media-gen (whose tests cover their behaviour): here they stop with AssetsReadError.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Brand, Presenter } from '../../src/project/index.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { eyelids, onChange } from '../../src/assets/blinks.ts'
import { AssetsReadError } from '../../src/assets/errors.ts'
import { outfitOf, pngSize, talking } from '../../src/assets/presenter.ts'
import { talkingScene, track } from '../../src/assets/presenter-track.ts'

let root: string
let presenter: Presenter

// A PNG header of 40×30 (the rest of the file is not read).
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0, 40, 0, 0, 0, 30])])

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'assets-read-talking-')))
  mkdirSync(join(root, 'presenter/base'), { recursive: true })
  writeFileSync(join(root, 'presenter/base/spiega.png'), PNG)
  presenter = { folder: join(root, 'presenter'), base_outfit: 'base', poses: ['spiega'], expression_sheets: [], roles: new Map(), talking: new Map([['base', ['spiega']]]) }
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const fit = (data: string): void => writeFileSync(join(root, 'presenter/base/mouth-fit-spiega.json'), data)

describe('talking', () => {
  it('reads the pose with its mouth patches', () => {
    fit('{"mouths": {"open": {"file": "mouths/spiega/open.png", "x": 1, "y": 2, "w": 3, "h": 4}}, "eyelids": {"file": "eyelids/spiega.png", "x": 5, "y": 6, "w": 7, "h": 8}}')
    const pose = talking(presenter, 'base', 'spiega', root)!
    expect([pose.width, pose.height, pose.mouths[0]![0], pose.mouths[0]![1].src]).toEqual([40, 30, 'open', join(root, 'presenter/base/mouths/spiega/open.png')])
    expect(eyelids(presenter, 'base', 'spiega', root)!.x).toBe(5)
    expect(talking(presenter, 'base', 'pensa', root)).toBeNull()
    expect(pngSize(join(root, 'presenter/base/spiega.png'))).toEqual([40, 30])
    expect(outfitOf(new Map([['outfit', '']]), presenter)).toBe('base')
    expect(onChange(1.0, 0.11, 1.3)).toBe(true)
  })

  it('stops with AssetsReadError on a fit file it cannot read', () => {
    fit('{"mouths": []}')
    const file = join(root, 'presenter/base/mouth-fit-spiega.json')
    expect(() => talking(presenter, 'base', 'spiega', root)).toThrow(AssetsReadError)
    expect(() => talking(presenter, 'base', 'spiega', root)).toThrow(`${file}: not a mouth fit file ('list' object has no attribute 'items'): cut it again with \`reelforge mouths\``)
    fit('{"eyelids": {"x": 1}}')
    expect(() => eyelids(presenter, 'base', 'spiega', root)).toThrow(`${file}: not an eyelid fit ('file'): cut it again with \`reelforge eyelids\``)
  })

  it('gives the talking data of a scene, and stops with AssetsReadError', () => {
    fit('{"mouths": {"open": {"file": "mouths/spiega/open.png", "x": 1, "y": 2, "w": 3, "h": 4}}}')
    const pack = { presenter } as unknown as Brand
    const found = track({ mouthRate: 10n, lead: 0, visemes: ['rest', 'open', 'open', 'rest'], bobRate: 10n, bob: [0, 0.5, 1, 0.5] })
    const slide = new Map<string, string>([['pose', 'spiega']])
    const scene = talkingScene(pack, new Map(), slide, 0.1, 0.2, found, root)!
    expect([scene.visemes, scene.bob, scene.bobFrame, scene.poses, scene.blink]).toEqual([[[0.1, 'open']], [[0.1, 0.5], [0.2, 1]], 0.1, [], null])
    fit('[]')
    expect(() => talkingScene(pack, new Map(), slide, 0, 1, found, root)).toThrow(AssetsReadError)
  })
})
