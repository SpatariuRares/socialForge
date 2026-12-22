// Every case of contracts/models/golden/, run exactly: the posts composed by their models, the
// built-in blocks described, filled and checked, the text and caption rules, and the brand pack
// loader, each compared with what ReelForge 0.16.0 gave, as JSON with Python's int and float apart.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pyjson, type py as projectPy } from '../../src/project/index.ts'
import { blockSeconds, check, fill as makeFill, formats, part, problemsOf, written, type Block } from '../../src/models/blocks/block.ts'
import { assetsHookSize, library } from './library.ts'
import { composed, firstScene } from '../../src/models/content.ts'
import { allModels, modelOf } from '../../src/models/models/index.ts'
import { firstScene as modelFirstScene, imageSlide, reelSeconds } from '../../src/models/models/model.ts'
import { openScope } from '../../src/models/loader.ts'
import { bySource } from '../../src/models/texts.ts'
import type { Py, PyDict } from '../../src/models/py.ts'
import type { Scope } from '../../src/models/scope.ts'
import { dumps, get, golden, materialize, outcome, overlay } from './helpers.ts'

type Dict = projectPy.PyDict

const same = (actual: projectPy.Json, expected: Py | undefined): void => expect(dumps(actual)).toBe(dumps(expected as projectPy.Json))

describe('compose.json', () => {
  const data = golden('compose.json') as Dict
  const projects = get(data, 'projects') as Dict
  for (const item of get(data, 'cases') as Dict[]) {
    it(String(get(item, 'case')), async () => {
      const root = materialize(get(projects, String(get(item, 'project'))) as Dict, get(item, 'files') as Dict)
      overlay(root)
      const scope = await openScope(root)
      const cf = String(get(item, 'cf'))
      const expected = get(item, 'expected') as Dict
      same(outcome(() => composed(cf, scope), root), expected.get('composed'))
      let copied: PyDict | null = null
      const folder = ['drafts', ''].map((state) => join(root, 'content', state, cf)).find((path) => existsSync(join(path, 'copy.json')))!
      try {
        copied = pyjson.loads(readFileSync(join(folder, 'copy.json'), 'utf8')) as PyDict
      } catch {
        copied = null
      }
      if (copied !== null) same(outcome(() => modelOf(copied!, scope).name, root), expected.get('model'))
      if (expected.has('carousel')) {
        let post: PyDict = copied!
        try {
          post = composed(cf, scope)
        } catch {
          post = copied!
        }
        const model = modelOf(copied!, scope)
        same(outcome(() => model.carousel(post, scope), root), expected.get('carousel'))
        same(outcome(() => model.reel(post, scope), root), expected.get('reel'))
        same(outcome(() => reelSeconds(model, post, scope), root), expected.get('reel_seconds'))
        same(outcome(() => imageSlide(model, post, scope), root), expected.get('image_slide'))
        same(outcome(() => modelFirstScene(model, copied!, scope), root), expected.get('first_scene'))
      }
      same(outcome(() => firstScene(null, scope), root), expected.get('shortest_first_scene'))
    })
  }
})

describe('blocks.json', () => {
  const data = golden('blocks.json') as Dict
  const projects = get(data, 'projects') as Dict
  const scopes = new Map<string, Promise<[Scope, string]>>()
  const scopeOf = (name: string): Promise<[Scope, string]> => {
    if (!scopes.has(name)) {
      scopes.set(
        name,
        (async () => {
          const root = materialize(get(projects, name) as Dict)
          overlay(root)
          return [await openScope(root), root] as [Scope, string]
        })(),
      )
    }
    return scopes.get(name)!
  }

  it('describes every built-in block', async () => {
    const [scope] = await scopeOf('fixture')
    const described = (get(data, 'describe') as Dict[]).map((item) => String(get(item, 'name')))
    expect(described).toEqual(scope.catalog.names().filter((name) => name !== 'closing'))
    for (const item of get(data, 'describe') as Dict[]) {
      const block = scope.catalog.get(get(item, 'name')) as Block
      const sound = (s: Block['sounds'][number]) => new Map<string, Py>([
        ['id', s.id],
        ['src', s.src],
        ['seconds', s.seconds],
        ['volume', s.volume],
        ['at', s.at],
        ['fade_in', s.fadeIn],
        ['fade_out', s.fadeOut],
        ['role', s.role],
      ])
      same(
        {
          name: block.name,
          theme: block.theme,
          themes: [...block.themes],
          once: block.once,
          opens: block.opens,
          fields: [...block.fields],
          words: new Map(Object.entries(block.words).map(([key, value]) => [key, BigInt(value)])),
          variables: block.variables.map((variable) => ({ ...variable })),
          poses: [...block.poses],
          sounds: block.sounds.map(sound),
          has_check: block.check !== null,
          has_seconds: block.seconds !== null,
          formats: formats(block, 'hyperframes'),
          folder: `<BLOCKS>/${block.name}`,
        },
        item,
      )
    }
  })

  for (const item of get(data, 'parts') as Dict[]) {
    const label = `part ${get(item, 'project')} ${get(item, 'block')} ${get(item, 'format')}.${get(item, 'suffix')}`
    it(label, async () => {
      const [scope] = await scopeOf(String(get(item, 'project')))
      expect(part(scope.catalog.get(get(item, 'block')), 'hyperframes', String(get(item, 'format')), String(get(item, 'suffix')), scope)).toBe(get(item, 'expected'))
    })
  }

  for (const item of get(data, 'check') as Dict[]) {
    it(`check ${get(item, 'project')} ${get(item, 'case')}`, async () => {
      const [scope, root] = await scopeOf(String(get(item, 'project')))
      const found = check(scope, 'slide 2 (x)', bySource(get(item, 'research')), {
        photos: get(item, 'photos') as Py[],
        previous: (get(item, 'previous') as PyDict | null) ?? null,
        names: Object.fromEntries(get(item, 'names') as Dict) as Record<string, string>,
      })
      same(outcome(() => problemsOf(scope.catalog.get(get(item, 'block')), get(item, 'slide') as PyDict, found), root), get(item, 'expected'))
    })
  }

  for (const item of get(data, 'fill') as Dict[]) {
    it(`fill ${get(item, 'project')} ${get(item, 'case')}`, async () => {
      const root = materialize(get(projects, String(get(item, 'project'))) as Dict, get(item, 'files') as Dict)
      overlay(root)
      const scope = await openScope(root)
      const stage = join(root, 'stage')
      mkdirSync(join(stage, 'assets'), { recursive: true })
      const block = scope.catalog.get(get(item, 'block'))
      const format = String(get(item, 'format'))
      same(
        outcome(() => {
          const source = part(block, 'hyperframes', format, 'html', scope)
          const html = written(block, source, get(item, 'slide') as PyDict, makeFill(scope, format, stage, get(item, 'post') as PyDict))
          return { html, assets: readdirSync(join(stage, 'assets')).sort() }
        }, root),
        get(item, 'expected'),
      )
    })
  }

  for (const [n, item] of (get(data, 'seconds') as Dict[]).entries()) {
    it(`seconds ${n + 1} ${get(item, 'block')}`, async () => {
      const [scope, root] = await scopeOf(String(get(item, 'project')))
      same(outcome(() => blockSeconds(scope.catalog.get(get(item, 'block')), get(item, 'slide') as PyDict, get(item, 'post') as PyDict, scope), root), get(item, 'expected'))
    })
  }

  it('offsets of who', async () => {
    const [scope] = await scopeOf('fixture')
    for (const item of get(data, 'offsets') as Dict[]) {
      same(new Map(Object.entries(scope.catalog.get('who').offsets(get(item, 'seconds') as bigint))) as Dict, get(item, 'expected'))
    }
  })
})

describe('library.json', () => {
  const cases = golden('library.json') as Dict[]
  for (const [n, item] of cases.entries()) {
    it(`${n + 1} ${get(item, 'function')}`, async () => {
      const { scope, root } = await library()
      const run = assetsHookSize(scope)[String(get(item, 'function'))]!
      same(outcome(() => run(...(get(item, 'args') as Py[])), root), get(item, 'expected'))
    })
  }
})

describe('loader.json', () => {
  const data = golden('loader.json') as Dict
  const projects = get(data, 'projects') as Dict
  for (const item of get(data, 'cases') as Dict[]) {
    it(String(get(item, 'case')), async () => {
      const root = materialize(get(projects, String(get(item, 'project'))) as Dict, get(item, 'typescript') as Dict)
      const scope = await openScope(root)
      let expected = dumps(get(item, 'expected') as projectPy.Json)
      for (const [from, to] of get(item, 'renamed') as Dict) expected = expected.replaceAll(from, String(to))
      const found = {
        blocks: outcome(() => scope.catalog.names(), root),
        models: outcome(() => allModels(scope).map((model) => model.name), root),
      }
      expect(dumps(found)).toBe(expected)
    })
  }
})
