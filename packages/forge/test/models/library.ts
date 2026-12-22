// The functions of contracts/models/golden/library.json, by their Python name, on the engine's
// test project.
import type { py as projectPy } from '../../src/project/index.ts'
import { hookSize } from '../../src/models/assets.ts'
import { openScope } from '../../src/models/loader.ts'
import { casefold, iter, lower, sum, type Num, type Py, type PyDict } from '../../src/models/py.ts'
import { hostname } from '../../src/models/url.ts'
import { captionProblems, coverMs, referenceProblems, slideThemes } from '../../src/models/rules.ts'
import { bySource, hookText, readingScene, tooLong, unknownNumbers } from '../../src/models/texts.ts'
import type { Scope } from '../../src/models/scope.ts'
import { get, golden, materialize, overlay } from './helpers.ts'

let opened: Promise<{ scope: Scope; root: string }> | null = null

/** The Scope of the engine's test project (the `fixture` project of blocks.json). */
export function library(): Promise<{ scope: Scope; root: string }> {
  opened ??= (async () => {
    const projects = get(golden('blocks.json') as projectPy.PyDict, 'projects') as projectPy.PyDict
    const root = materialize(get(projects, 'fixture') as projectPy.PyDict)
    overlay(root)
    return { scope: await openScope(root), root }
  })()
  return opened
}

type Run = (...args: Py[]) => unknown

const words = (value: Py): Record<string, number> => Object.fromEntries([...(value as PyDict)].map(([key, limit]) => [key, Number(limit)]))
const research = (facts: Py): PyDict => {
  const found = bySource(facts)
  return new Map(found.keys().map((url, n) => [String(url), found.values()[n]!]))
}

/** The functions, each called as library.json calls it. */
export function assetsHookSize(scope: Scope): Record<string, Run> {
  return {
    hook_text: (hook) => hookText(hook),
    hook_size: (hook) => hookSize(hook),
    reading_scene: (said, bounds) => readingScene(said, [(bounds as Py[])[0] as bigint, (bounds as Py[])[1] as bigint]),
    too_long: (slide, where, limits, names) => tooLong(slide, String(where), words(limits), (names as ReadonlyMap<string, string> | undefined) ?? null),
    by_source: (facts) => research(facts),
    unknown_numbers: (slide, facts) => unknownNumbers(slide, bySource(facts)),
    cover_ms: (seconds) => coverMs(seconds as number),
    caption_problems: (caption, facts) => captionProblems(caption, facts ?? null, scope),
    slide_themes: (slides) => slideThemes(iter(slides), scope),
    reference_problems: (facts, slides) => referenceProblems(facts, iter(slides)),
    hostname: (url) => hostname(url),
    sum: (values) => sum(values as Num[]),
    casefold: (said) => casefold(said as string),
    lower: (said) => lower(said as string),
  }
}
