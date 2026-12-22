/**
 * Scena 3D («scene3d»): the Three.js models of the brand pack ([three] of brand.toml) placed by
 * id, under an optional title on one line. The slide holds only data:
 *
 *     {"kind": "scene3d", "title": "Il robot", "at": 0.5,
 *      "instances": [{"id": "hero", "model": "robot", "position": [-200, 0, 0],
 *        "rotation": [0, 15, 0], "scale": 0.8, "controls": {"expression": "neutro"},
 *        "keyframes": [{"time": 0, "controls": {"gaze": -15}}, {"time": 1, "controls": {"gaze": 15}}]}]}
 *
 * In the reel the scene plays its keyframes and lasts `seconds` (from 1 to 20), or the last
 * keyframe plus one second, at least 4. In the carousel and in the standalone image the slide is
 * a still: the frame at `at` seconds (0 if absent). As the first slide it is the cover, like the
 * image block.
 */

import { general } from '../../util/pyformat.ts'
import { py, three } from '../../project/index.ts'
import { add, compare, contains, dict, get, hashable, isDict, isList, isStr, item, iter, len, max, PyException, type Num, type Py, type PyDict } from '../py.ts'
import { tooLong, unknownNumbers } from '../texts.ts'
import { block, escape, slots, withTheme, type Check, type Fill } from './block.ts'
import { coverOnly, coverTag } from './image.ts'
import type { Scope } from '../scope.ts'

export const WORDS: Readonly<Record<string, number>> = { tag: 3, title: 5 }
export const TITLE_CHARS = 20
export const FIELDS = ['kind', 'title', 'tag', 'theme', 'instances', 'at', 'seconds'] as const
export const INSTANCE_FIELDS = ['id', 'model', 'position', 'rotation', 'scale', 'controls', 'keyframes'] as const
export const MAX_INSTANCES = 8
export const SECONDS = 4n
export const MAX_SECONDS = 20n
/** Where the staged models are, from the page. */
export const STAGED = 'assets/three'
export const SCENE = /data-scene="\{\}"/
/** An instance id: Python's `^[a-z][a-z0-9-]*$` with re.match, whose `$` also matches before a
 * final newline. */
export const ID = /^[a-z][a-z0-9-]*\n?$/

/** three.is_number: an int or a float, not a bool, finite. */
export const isNumber = (value: Py | undefined): value is Num => typeof value === 'bigint' || (typeof value === 'number' && Number.isFinite(value))

const g = (value: Num): string => general(Number(value))

/** The rules of a 3D scene: models of the brand pack's catalog, each instance with its id, its
 * place and controls within the catalog's limits, keyframes in time order; the title on one line
 * with figures only from the research facts, and no other field. */
export function sceneProblems(slide: PyDict, check: Check): string[] {
  const where = check.where
  const pack = check.scope.brand
  if (pack.three === null) return [`${where}: «scene3d» places the Three.js models of the brand pack, and brand.toml has no [three] table`]
  const problems = tooLong(slide, where, WORDS, check.names)
  if (len(get(slide, 'title', '')) > TITLE_CHARS) problems.push(`${where}: «title» over ${TITLE_CHARS} characters, it does not fit a line`)
  const extra = (iter(slide) as string[]).filter((name) => !(FIELDS as readonly string[]).includes(name))
  if (extra.length) problems.push(`${where}: «scene3d» has no ${extra.join(', ')}`)
  for (const name of ['at', 'seconds']) {
    if (contains(slide, name) && !isNumber(item(slide, name))) problems.push(`${where}: ${name} is a number of seconds`)
  }
  const at = get(slide, 'at')
  if (isNumber(at) && at < 0) problems.push(`${where}: at is a number of seconds from 0`)
  const seconds = get(slide, 'seconds')
  if (isNumber(seconds) && !(1 <= seconds && seconds <= MAX_SECONDS)) problems.push(`${where}: seconds goes from 1 to ${MAX_SECONDS}`)
  const instances = get(slide, 'instances')
  if (!isList(instances) || !instances.length) return [...problems, `${where}: instances missing, the list of the models it shows`]
  if (instances.length > MAX_INSTANCES) problems.push(`${where}: ${instances.length} instances, at most ${MAX_INSTANCES}`)
  const seen = new Set<string>()
  instances.forEach((instance, n) => problems.push(...instanceProblems(instance, n + 1, where, seen, pack.three!)))
  const unknown = unknownNumbers(new Map([['title', get(slide, 'title', '')!]]), check.research)
  if (unknown.length) problems.push(`${where}: ${unknown.join(', ')} is not in the research facts`)
  return problems
}

export function instanceProblems(instance: Py, n: number, where: string, seen: Set<string>, models: three.Three): string[] {
  if (!isDict(instance)) return [`${where}: instance ${n} is an object with id and model`]
  const name = get(instance, 'id')
  if (!isStr(name) || !ID.test(name)) return [`${where}: instance ${n}, id: lower case letters, digits and dashes, e.g. hero`]
  const at = `${where}: instance «${name}»`
  if (seen.has(name)) return [`${at}, id: twice in the scene`]
  seen.add(name)
  const found: string[] = []
  const extra = (iter(instance) as string[]).filter((key) => !(INSTANCE_FIELDS as readonly string[]).includes(key))
  if (extra.length) found.push(`${at}: no ${extra.join(', ')}, an instance has ${INSTANCE_FIELDS.join(', ')}`)
  for (const key of ['position', 'rotation']) {
    const value = get(instance, key, [0n, 0n, 0n])
    if (!(isList(value) && value.length === 3 && value.every(isNumber))) found.push(`${at}, ${key}: three numbers, x, y and z`)
  }
  const scale = get(instance, 'scale', 1n)
  if (!isNumber(scale) || scale <= 0) found.push(`${at}, scale: a number above 0`)
  const wanted = get(instance, 'model')
  hashable(wanted)
  const model = typeof wanted === 'string' ? models.models.get(wanted) : undefined
  if (model === undefined) {
    const known = [...models.models.keys()].join(', ') || 'none'
    return [...found, `${at}, model: unknown «${py.str(wanted ?? null)}», the catalog has ${known}`]
  }
  found.push(...three.controlProblems(model, get(instance, 'controls', new Map()), `${at}, controls`))
  const keyframes = get(instance, 'keyframes', [])
  if (!isList(keyframes)) return [...found, `${at}, keyframes: a list of {time, controls}`]
  let before: Num = -1.0
  keyframes.forEach((keyframe, k) => {
    const field = `${at}, keyframes[${k}]`
    if (!isDict(keyframe) || keyframe.size !== 2 || !keyframe.has('time') || !keyframe.has('controls')) {
      found.push(`${field}: an object with time and controls`)
      return
    }
    const time = keyframe.get('time')!
    if (!isNumber(time) || time < 0) found.push(`${field}.time: a number of seconds from 0`)
    else if (time <= before) found.push(`${field}.time: ${g(time)} comes after ${g(before)}, keyframes go in order`)
    else before = time
    found.push(...three.controlProblems(model, keyframe.get('controls')!, `${field}.controls`))
  })
  return found
}

/** How long the scene lasts in the reel: `seconds`, or its last keyframe plus one second, at
 * least SECONDS. */
export function seconds(slide: PyDict): Num {
  const own = get(slide, 'seconds')
  if (isNumber(own)) return own
  let last: Py | undefined
  for (const instance of iter(get(slide, 'instances', []))) {
    for (const keyframe of iter(get(instance, 'keyframes', []))) {
      const time = get(keyframe, 'time', 0n)!
      if (last === undefined || compare(time, last, 'gt')) last = time
    }
  }
  return max(SECONDS, add(last ?? 0n, 1n))
}

/** What the runtime draws: each instance with its module and the model's defaults, the frame of
 * a still (`at`), and the module that lights the scene. */
export function sceneData(slide: PyDict, format: string, scope: Scope): PyDict {
  const pack = scope.brand.three
  if (pack === null) throw new PyException('AttributeError', "'NoneType' object has no attribute 'models'")
  const instances = iter(item(slide, 'instances')).map((instance) => {
    const wanted = item(instance, 'model')
    hashable(wanted)
    const model = typeof wanted === 'string' ? pack.models.get(wanted) : undefined
    if (model === undefined) throw new PyException('KeyError', py.repr(wanted))
    return new Map<string, Py>([
      ['id', item(instance, 'id')],
      ['model', model.id],
      ['revision', model.revision],
      ['module', `./${STAGED}/brand/${model.source}`],
      ['defaults', dict(model.defaults)],
      ['position', get(instance, 'position', [0n, 0n, 0n])!],
      ['rotation', get(instance, 'rotation', [0n, 0n, 0n])!],
      ['scale', get(instance, 'scale', 1n)!],
      ['controls', get(instance, 'controls', new Map())!],
      ['keyframes', get(instance, 'keyframes', [])!],
    ])
  })
  return new Map<string, Py>([
    ['still', format !== 'reel'],
    ['at', get(slide, 'at', 0n)!],
    ['stage', pack.stage],
    ['instances', instances],
  ])
}

/** The scene in the fragment (data-scene, read by the runtime), with the title, the tag and the
 * background; the swipe hint only on the cover. */
export function fill(source: string, slide: PyDict, fill: Fill): string {
  const shown = new Map(slide)
  shown.set('tag', coverTag(slide, fill))
  shown.set('title', get(slide, 'title', '')!)
  const written = slots(source, shown, fill.scope)
  const data = escape(py.dumps(sceneData(slide, fill.format, fill.scope)))
  return coverOnly(withTheme(written, slide).replace(SCENE, () => `data-scene="${data}"`), slide)
}

export const BLOCK = block({
  name: 'scene3d',
  opens: true,
  check: sceneProblems,
  fill,
  seconds,
})
