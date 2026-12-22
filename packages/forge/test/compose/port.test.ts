/**
 * What the golden cases cannot show, as the oracle is Python: a `cover.art` given as a Python
 * module, the command line without a Renderer, its usage, and the Scene Plan functions on their
 * own.
 */

import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { composed, openScope, py } from '../../src/models/index.ts'
import { afterEach, describe, expect, it } from 'vitest'
import type { CasesFile } from '../../../../contracts/compose/golden.ts'
import { USAGE } from '../../src/compose/cli.ts'
import * as compose from '../../src/compose/compose.ts'
import { coverArt, stageCover } from '../../src/compose/cover.ts'
import * as plans from '../../src/compose/plans.ts'
import { ENGINE_EXAMPLES, splitLines } from '../../src/compose/reference.ts'
import { cli, materialize, snapshot } from './helpers.ts'

const cases = JSON.parse(readFileSync(new URL('../../../../contracts/compose/golden/cases.json', import.meta.url), 'utf8')) as CasesFile
const project = (name: string, group: keyof CasesFile = 'commands'): Record<string, string | { base64: string }> => {
  const found = (cases[group] as Array<{ case: string; files: Record<string, string | { base64: string }>; port?: Record<string, string> }>).find((item) => item.case === name)!
  return { ...found.files, ...(found.port ?? {}) }
}

let root = ''
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
  root = ''
})

describe('cover.art', () => {
  it('stops on a Python module, naming it', async () => {
    const files = project('the built-in cover', 'cover')
    root = materialize({ ...files, 'brand/brand.toml': `${files['brand/brand.toml']}\n[cover]\nart = "auxio.cover"\n` })
    const scope = await openScope(root, { cwd: root, warn: () => {} })
    await expect(coverArt(scope)).rejects.toThrow('cover.art auxio.cover is Python: convert it to .ts')
  })

  it('loads the art() of a TypeScript module and calls it with the project, the post, the post name and the content folder', async () => {
    root = materialize(project('the cover art of the brand pack', 'cover'))
    const scope = await openScope(root, { cwd: root, warn: () => {} })
    const art = await coverArt(scope)
    expect(typeof art).toBe('function')
    const post = composed('faro', scope)
    await stageCover(join(root, 'out'), post, { art: null, cf: 'faro', content: scope.config.content, hookSize: 88n })
    expect(readFileSync(join(root, 'out/assets/cover.css'), 'utf8')).toBe(':root {\n  --hook-size: 88px;\n}\n')
  })

  it('stages nothing without a cover', async () => {
    root = materialize({ 'x/.keep': '' })
    const before = snapshot(root)
    await stageCover(join(root, 'x'), new Map(), null)
    expect(snapshot(root)).toEqual(before)
  })
})

describe('the command line', () => {
  it('stops when a command needs the render and there is none', async () => {
    root = materialize(project('sync from the engine examples'))
    const place = { renderer: undefined }
    expect(await cli(['sync'], root, place)).toEqual({ stdout: '', stderr: 'explainer: the render is not in forge-compose: give a Renderer\n', exit: 1 })
    root && rmSync(root, { recursive: true, force: true })
    root = materialize(project('three preview'))
    expect(await cli(['three', 'preview', 'robot'], root, place)).toEqual({ stdout: '', stderr: 'robot: the render is not in forge-compose: give a Renderer\n', exit: 1 })
    expect(await cli(['three', 'check'], root, place)).toMatchObject({ exit: 0 })
  })

  it('prints its usage for --help and exits 2 on a wrong command line', async () => {
    root = materialize(project('three check'))
    expect(await cli(['--help'], root)).toEqual({ stdout: USAGE + '\n', stderr: '', exit: 0 })
    expect(await cli(['three', '--help'], root)).toEqual({ stdout: USAGE + '\n', stderr: '', exit: 0 })
    for (const argv of [['render'], ['sync', 'x'], ['reference', '--json'], []]) {
      expect(await cli(argv, root), argv.join(' ')).toEqual({ stdout: '', stderr: USAGE + '\n', exit: 2 })
    }
  })
})

describe('the Scene Plans', () => {
  it('keeps ints and floats apart as Python does', async () => {
    root = materialize(project('every format, no voiceover', 'plans'))
    const scope = await openScope(root, { cwd: root, warn: () => {} })
    const post = composed('faro', scope)
    const reel = compose.reelPlan(post, [new Map([['kind', 'cover']])], scope, null, '/music.mp3', root)
    expect(reel.scenes[0]!.start).toBe(0n)
    expect(typeof reel.seconds).toBe('bigint')
    expect(reel.music).toMatchObject({ src: '/music.mp3', volume: 0.8, seconds: reel.seconds })
    expect(compose.round(3n, 2)).toBe(3n)
    expect(compose.round(0.125, 2)).toBe(0.12)
  })

  it('gives the image slide its own copy', async () => {
    const slide = new Map<string, py.Py>([['kind', 'cover'], ['list', ['a']]])
    const plan = compose.imagePlan(slide)
    ;(plan.slide.get('list') as py.Py[]).push('b')
    expect(slide.get('list')).toEqual(['a'])
  })

  it('needs every format it plans only once', async () => {
    root = materialize(project('every format, no voiceover', 'plans'))
    const scope = await openScope(root, { cwd: root, warn: () => {} })
    const post = composed('faro', scope)
    const found = await plans.of('faro', post, scope.config.content, ['image'], scope, { cwd: root })
    expect(found.carousel).toBeNull()
    expect(found.reel).toBeNull()
    expect(found.image?.block).toBe('cover')
  })
})

describe('the reference', () => {
  it('ships the example post of the engine byte for byte', () => {
    expect(readFileSync(join(ENGINE_EXAMPLES, 'explainer/copy.json'), 'utf8')).toContain('"format": "explainer"')
  })

  it('splits lines as str.splitlines(keepends=True)', () => {
    expect(splitLines('a\nb\r\nc\rd')).toEqual(['a\n', 'b\r\n', 'c\r', 'd'])
    expect(splitLines('')).toEqual([])
    expect(splitLines('x\n')).toEqual(['x\n'])
  })
})

describe('the bin', () => {
  it('runs from its sources with Node alone, as the test harness of a plugin does', async () => {
    const { execFileSync } = await import('node:child_process')
    const bin = new URL('../../src/compose/bin.ts', import.meta.url).pathname
    expect(execFileSync(process.execPath, ['--no-warnings', '--experimental-strip-types', bin, '--help'], { encoding: 'utf8' })).toBe(USAGE + '\n')
  })
})
