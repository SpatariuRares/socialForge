/**
 * The seam with the engine: what choice.json, written by `variants pick`, means for the commands
 * that stay in the engine. `reelforge check` and `reelforge render` call `guard()` before they
 * go on (ReelForge's reader_test.guard); `reelforge record` puts `readerSummary()` in
 * publication.json as its `reader_test` block (ReelForge's publication.reader_summary). The
 * engine catches ReaderTestError, prints its message and exits 1 (`check`, `render`), or prefixes
 * it with the post (`record`: `<post>: <message>`). Neither function writes anything.
 */

import { readFileSync } from 'node:fs'
import { paths, py, pyjson, pypath, type Config } from '@social-forge/project'
import type { Py, PyDict } from '@social-forge/models'
import { unifiedDiff } from './difflib.ts'
import { ReaderTestError } from './errors.ts'
import { canonical, dumps, str } from './py.ts'
import { CHOICE, loadChoice, readerView, revision, variantsFolder } from './reader-test.ts'

/** The file of the choice of post `cf` in the renders `out`. */
export const choiceFile = (cf: string, out: string): string => pypath.join(variantsFolder(cf, out), CHOICE)

/** Once a variant is picked, the visible text of the post must be the one the readers read: an
 * image changed is fine, a hook or a slide changed stops with the difference, to be read again
 * as a new variant before the render. A choice.json whose revision is not the text it records
 * stops too. Without choice.json, nothing; one without `version` guards the same. */
export function guard(cf: string, content: string, out: string, config: Config): void {
  const file = choiceFile(cf, out)
  if (!pypath.isFile(file)) return
  const choice = loadChoice(file)
  const read: Py = choice.get('read') ?? null
  if (choice.has('revision') && !py.equal(choice.get('revision'), revision(read))) {
    throw new ReaderTestError(
      `${file}: choice.json of ${cf} does not hold, its revision is not the text it records (edited by hand?): pick the variant again (reelforge variants pick)`,
    )
  }
  const copy = pyjson.loads(readFileSync(pypath.join(paths.postFolder(config, cf, content), 'copy.json'), 'utf8')) as PyDict
  const hidden = choice.get('hidden')
  const now = readerView(copy, Array.isArray(hidden) ? (hidden as string[]) : [])
  if (canonical(now) === canonical(read)) return
  const before = py.splitlines(dumps(read))
  const after = py.splitlines(dumps(now))
  const diff = unifiedDiff(before, after, `variant ${str(choice.get('variant'))}`, 'copy.json').join('\n')
  throw new ReaderTestError(
    `the visible text of ${cf} is not the variant ${str(choice.get('variant'))} the readers read:\n${diff}\n` +
      `To keep it, put it in a new variant (variants/<id>/copy.json), have it read (reelforge variants check ${cf}) and pick it.`,
  )
}

/** The reader test of post `name` for its publication record, from the choice.json in `out`;
 * null without one. A choice.json of an earlier engine gives the variant and the revision alone.
 * Stops with ReaderTestError (`… is not JSON (…): nothing was recorded`) on a file that does not
 * read, before the engine moves anything. */
export function readerSummary(name: string, out: string): PyDict | null {
  const file = choiceFile(name, out)
  if (!pypath.isFile(file)) return null
  let choice: Py
  try {
    choice = pyjson.loads(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new ReaderTestError(`${file} is not JSON (${error.message}): nothing was recorded`)
    throw error
  }
  if (!(choice instanceof Map)) throw new ReaderTestError(`${file} is not a JSON object: nothing was recorded`)
  const found = choice.get('decision')
  const decision: PyDict = found instanceof Map ? found : new Map()
  let below: Py = decision.get('below_threshold') ?? null
  const finalist = decision.get('finalist')
  // A decision written by hand before the engine kept one: `finalist: false`.
  if (below === null && typeof finalist === 'boolean') below = !finalist
  const given = choice.get('revision')
  return new Map<string, Py>([
    ['variant', choice.get('variant') ?? null],
    ['revision', py.truthy(given) ? given! : revision(choice.has('read') ? choice.get('read')! : new Map())],
    ['below_threshold', below],
    ['reason', decision.get('reason') ?? null],
    ['by', decision.get('by') ?? null],
    ['score', decision.get('score') ?? null],
    ['scores', decision.get('scores') ?? null],
    ['thresholds', decision.get('thresholds') ?? null],
    ['simulated', true],
  ])
}

/** Which variant is picked for post `cf` and what it means for `check` and `render`: null when
 * none is (they go on as without a reader test), else the variant, the revision of the text its
 * readers read and the fields of the post they saw; `guard()` holds them to it. */
export function chosen(cf: string, out: string): { variant: Py; revision: string; read: Py; hidden: string[] } | null {
  const file = choiceFile(cf, out)
  if (!pypath.isFile(file)) return null
  const choice = loadChoice(file)
  const read: Py = choice.get('read') ?? null
  const hidden = choice.get('hidden')
  const given = choice.get('revision')
  return {
    variant: choice.get('variant') ?? null,
    revision: typeof given === 'string' && given ? given : revision(read),
    read,
    hidden: Array.isArray(hidden) ? (hidden as string[]) : [],
  }
}
