/**
 * What the port does that ReelForge 0.16.0 cannot show: a brand pack still in Python, a Python
 * module beside its TypeScript twin, the usage and the help, a missing answer file, the injected
 * clock. The golden cases cover everything else.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { USAGE } from '../../src/carousel/cli.ts'
import { cli } from './helpers.ts'
import { BRAND, ReaderProject } from '../reader/project.ts'

let t: ReaderProject
beforeEach(() => {
  t = new ReaderProject()
})
afterEach(() => t.cleanup())

const MODEL = "import { EXPLAINER, model } from '@social-forge/models'\n\nexport const MODEL = model({ ...EXPLAINER, name: 'mine' })\n"

describe('a brand pack in Python', () => {
  it('stops every command with the line of the loader, exit 1', async () => {
    t.write('brand/brand.toml', BRAND + '\n[models]\nfolder = "brand/models"\n')
    t.write('brand/models/mine.py', 'MODEL = None\n')
    t.variant(1)
    for (const argv of [
      ['variants', 'check', 'post'],
      ['variants', 'rank', 'post'],
      ['variants', 'pick', 'post', '01'],
    ]) {
      const done = await t.run(...argv)
      expect(done, argv.join(' ')).toEqual({ stdout: '', stderr: 'model mine is Python: convert it to .ts\n', exit: 1 })
    }
  })

  it('stops on a Python block too', async () => {
    t.write('brand/brand.toml', BRAND + '\n[blocks]\nfolder = "brand/blocks"\n')
    t.write('brand/blocks/closing/__init__.py', 'BLOCK = None\n')
    const done = await t.run('variants', 'check', 'post')
    expect(done).toEqual({ stdout: '', stderr: 'block closing is Python: convert it to .ts\n', exit: 1 })
  })

  it('ignores a Python module beside its twin, with one line on stderr', async () => {
    t.write('brand/brand.toml', BRAND + '\n[models]\nfolder = "brand/models"\n')
    t.write('brand/models/mine.py', 'MODEL = None\n')
    t.write('brand/models/mine.ts', MODEL)
    t.variant(1)
    const done = await t.run('variants', 'check', 'post')
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stderr).toBe('models/mine.py ignored: models/mine.ts is used\n')
    expect(done.stdout).toContain('variant 01: to read by dev')
  })

  it('composes a variant with the brand pack model when copy.json has no format', async () => {
    t.write('brand/brand.toml', BRAND + '\n[models]\nfolder = "brand/models"\ndefault = "mine"\n')
    t.write('brand/models/mine.ts', MODEL)
    t.variant(1, null, { format: undefined })
    t.variant(2, null, { format: undefined, slides: [] })
    const state = await t.checkJson()
    expect(state.variants.map((v: any) => [v.id, v.usable])).toEqual([
      ['01', true],
      ['02', false],
    ])
  })
})

describe('the command line', () => {
  it('prints the usage with exit 2 on a wrong command line, and with --help exit 0', async () => {
    for (const argv of [[], ['variants'], ['check', 'post'], ['variants', 'check'], ['variants', 'nothing', 'post']]) {
      expect(await t.run(...argv), argv.join(' ')).toEqual({ stdout: '', stderr: USAGE + '\n', exit: 2 })
    }
    for (const argv of [['--help'], ['-h'], ['variants', '--help']]) {
      expect(await t.run(...argv)).toEqual({ stdout: USAGE + '\n', stderr: '', exit: 0 })
    }
    expect((await t.run('check', '--help')).exit).toBe(2)
  })

  it('says in one line that the answer file is missing', async () => {
    t.variant(1)
    const done = await t.run('variants', 'record', 'post', '01', 'dev', 'nowhere.json')
    expect(done).toEqual({ stdout: '', stderr: "[Errno 2] No such file or directory: 'nowhere.json'\n", exit: 1 })
  })

  it('stops outside a project', async () => {
    const done = await cli(['variants', 'check', 'post'], '/')
    expect(done.exit).toBe(1)
    expect(done.stderr).toContain('reelforge.toml')
  })

  it('takes the time of a pick and an unpick from the clock', async () => {
    t.variant(1)
    await t.readAll({ 1: 9 })
    expect((await t.run('variants', 'pick', 'post', '01')).exit).toBe(0)
    expect(t.json('out/post/variants/choice.json').decision.at).toBe('2026-12-22T10:00:00+00:00')
    expect((await t.run('variants', 'unpick', 'post')).exit).toBe(0)
    expect(t.json('out/post/variants/choices/01.json').undone).toBe('2026-12-22T10:00:00+00:00')
  })
})
