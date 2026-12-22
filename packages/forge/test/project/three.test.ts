// ReelForge's tests/test_three.py: the Three.js models of the brand pack ([three] of brand.toml
// and its catalog). The scene3d block, the fill, the staging, the delivery and the `three`
// command are out of the port: the catalog tests run through brand.load, and of the scene and
// preview checks what is left is the controls check of a model (three.controlProblems), with the
// same `where` the block and the command give it.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as brand from '../../src/project/brand.ts'
import { BrandError } from '../../src/project/brand.ts'
import type { Py, PyDict } from '../../src/project/py.ts'
import * as three from '../../src/project/three.ts'
import { append, handoffProject, read, remove, write, writeConfig } from './helpers-b.ts'

const THREE = `
[three]
folder = "brand/three"
library = "brand/three/lib/three.module.min.js"
stage = "studio/lights"

[three.imports]
"studio/lights" = "lights.mjs"
`
const ROBOT = {
  id: 'robot',
  revision: 3,
  label: 'Robot',
  source: 'robot.mjs',
  defaults: { expression: 'neutro', gaze: 0, antenna: true, face: { pupil: 50 } },
  limits: { gaze: [-30, 30], 'face.pupil': [0, 100] },
  values: { expression: ['neutro', 'felice', 'sorpreso'] },
}
const STAMP = { id: 'stamp', revision: 1, source: 'stamp.mjs', defaults: { inked: false } }

let root: string
let brandDir: string
let models: string

const current = (): brand.Brand => brand.load(brandDir, root, () => {})
const catalog = (entries: object[]): void => writeFileSync(join(models, 'catalog.json'), JSON.stringify(entries))
/** The message every command stops with, from the brand pack. */
const stop = (): string => {
  try {
    current()
  } catch (error) {
    expect(error).toBeInstanceOf(BrandError)
    return (error as Error).message
  }
  throw new Error('no BrandError')
}
const map = (entries: Record<string, Py>): PyDict => new Map(Object.entries(entries))

beforeEach(() => {
  root = handoffProject('three')
  brandDir = join(root, 'brand')
  writeConfig(root, 'en', 'educational', ['carousel', 'reel'])
  models = join(brandDir, 'three')
  mkdirSync(join(models, 'lib'), { recursive: true })
  writeFileSync(join(models, 'lib/three.module.min.js'), "export const REVISION = '170'\n")
  write(join(models, 'node_modules/three/package.json'), '{}')
  for (const name of ['robot.mjs', 'stamp.mjs', 'lights.mjs']) writeFileSync(join(models, name), `// ${name}\n`)
  catalog([ROBOT, STAMP])
  append(join(brandDir, 'brand.toml'), THREE)
})
afterEach(() => remove(root))

describe('CatalogTest', () => {
  it('test_the_catalog_is_read_with_the_controls_of_each_model', () => {
    const found = current().three!.models
    expect([...found.keys()]).toEqual(['robot', 'stamp'])
    expect(three.controls(found.get('robot')!)).toEqual(['expression', 'gaze', 'antenna', 'face.pupil'])
    expect(found.get('robot')!.limits.get('gaze')).toEqual([-30n, 30n])
    expect(found.get('robot')!.source).toBe('robot.mjs')
  })

  it('test_a_broken_catalog_stops_every_command_with_the_model_and_the_field', () => {
    for (const [entry, message] of [
      [{ ...ROBOT, source: 'missing.mjs' }, 'model «robot» source: '],
      [{ ...ROBOT, limits: { gaze: [30, -30] } }, 'model «robot»: limits maps each number'],
      [{ ...ROBOT, defaults: { gaze: 99 } }, 'model «robot»: defaults.gaze: 99 is outside'],
      [{ ...ROBOT, id: 'Robot' }, 'model 1: id is lower case letters'],
      [{ ...ROBOT, revision: null }, 'model «robot»: revision is missing'],
    ] as const) {
      catalog([entry])
      expect(stop(), message).toContain(message)
    }
    catalog([ROBOT, ROBOT])
    expect(stop()).toContain('model «robot» twice')
  })

  it('test_a_shared_module_outside_the_folder_or_an_unknown_stage_stops', () => {
    const file = join(brandDir, 'brand.toml')
    const toml = read(file)
    writeFileSync(file, toml.replace('"studio/lights" = "lights.mjs"', '"studio/lights" = "../x.mjs"'))
    writeFileSync(join(brandDir, 'x.mjs'), '')
    expect(stop()).toContain('is outside three.folder')
    writeFileSync(file, toml.replace('stage = "studio/lights"', 'stage = "studio/none"'))
    expect(stop()).toContain('three.stage «studio/none» is not a name of three.imports')
  })
})

describe('SceneCheckTest', () => {
  // Only the controls part: the slide prefix, the unknown model «box» and the render are the
  // scene3d block's, out of the port.
  it('test_an_unknown_model_or_a_value_out_of_range_names_slide_instance_and_field', () => {
    const robot = current().three!.models.get('robot')!
    const found = [
      ...three.controlProblems(robot, map({ gaze: -15n }), 'instance «hero», keyframes[0].controls'),
      ...three.controlProblems(robot, map({ gaze: 40n }), 'instance «hero», keyframes[1].controls'),
      ...three.controlProblems(
        robot,
        map({ expression: 'triste', face: map({ pupil: 120n }), ears: 1n }),
        'instance «sidekick», controls',
      ),
    ].join('\n')
    for (const expected of [
      'instance «hero», keyframes[1].controls.gaze: 40 is outside -30..30',
      'instance «sidekick», controls.expression: «triste» is not one of neutro, felice, sorpreso',
      'instance «sidekick», controls.face.pupil: 120 is outside 0..100',
      'instance «sidekick», controls.ears: «robot» has no control ears',
    ]) {
      expect(found).toContain(expected)
    }
    expect(found).not.toContain('keyframes[0]')
  })
})

describe('ThreeCommandTest', () => {
  // The printing of `three check` is the command's, out of the port: the fields it prints are
  // here.
  it('test_three_check_lists_each_model_with_its_revision_and_controls', () => {
    const found = current().three!.models
    const robot = found.get('robot')!
    const stamp = found.get('stamp')!
    expect([robot.revision, robot.source, three.controls(robot).join(', ')]).toEqual([3n, 'robot.mjs', 'expression, gaze, antenna, face.pupil'])
    expect([stamp.revision, stamp.source, three.controls(stamp).join(', ')]).toEqual([1n, 'stamp.mjs', 'inked'])
  })

  // `gaze=45 face.pupil=x` as the command parses them: 45 a number, x a string, face.pupil nested.
  it('test_three_preview_checks_the_controls_before_the_render', () => {
    const robot = current().three!.models.get('robot')!
    const found = three.controlProblems(robot, map({ gaze: 45n, face: map({ pupil: 'x' }) }), 'controls').join('\n')
    expect(found).toContain('controls.gaze: 45 is outside -30..30')
    expect(found).toContain('controls.face.pupil: "x" is not a number')
  })
})
