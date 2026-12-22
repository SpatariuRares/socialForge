/**
 * The cases of contracts/repository/golden/cases.json, written by ReelForge 0.16.0 with the real
 * git: each content repo set up as ReelForge's was, the move done as packages/content does it
 * (the folder renamed, then onTransition), and `gitTransition` must leave git as ReelForge did:
 * the same commit (its hash, so its tree, parents, author, committer, dates and message), the same
 * files changed, the same tree, the same working tree and, with push `always`, the same refs on
 * the remote; the reason a move is not saved must be ReelForge's. With `never` and `ask`, the
 * commit is the same and the remote does not move. The command lines themselves are replayed
 * through forge-content in packages/content (test/repository.test.ts).
 */

import { mkdirSync, readFileSync, renameSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { Case, CasesFile } from '../../../../contracts/repository/golden.ts'
import { fixedGit, NO_GIT } from '../../src/repository/git.ts'
import { gitTransition, type Moved } from '../../src/repository/transition.ts'
import { cleanup, GIT, gitPart, prepared, state, unsavedOf } from './golden-helpers.ts'

const cases = JSON.parse(readFileSync(new URL('../../../../contracts/repository/golden/cases.json', import.meta.url), 'utf8')) as CasesFile
afterAll(cleanup)

const STATES = ['drafts', 'approved', 'published']

/** packages/content's move of `post` to `target`: null when it is already there or later. */
function move(root: string, verb: string, cf: string): Moved | null {
  const content = join(root, 'content')
  const target = verb === 'approve' ? 'approved' : 'published'
  const state = STATES.find((name) => existsSync(join(content, name, cf)))!
  if (STATES.indexOf(state) >= STATES.indexOf(target)) return null
  mkdirSync(join(content, target), { recursive: true })
  renameSync(join(content, state, cf), join(content, target, cf))
  return { cf, repo: content, old: `${state}/${cf}`, new: `${target}/${cf}`, message: `${cf}: ${target}` }
}

async function replay(found: Case, push: 'always' | 'never' | 'ask'): Promise<void> {
  const { root, env, fakeGit } = await prepared(cases, found)
  expect(await state(root, env), 'the setup').toEqual(found.before)
  const said: string[] = []
  const lookup = found.git === 'real' ? fixedGit(GIT) : fixedGit(fakeGit)
  const transition = gitTransition({ push, env, lookup, say: (line) => said.push(line) })
  let remote = found.before.remote
  for (const step of found.steps) {
    const label = `${found.case}: ${step.argv.join(' ')} (${push})`
    const moved = move(root, step.argv[0]!, step.argv[1]!)
    if (moved === null || !existsSync(join(root, 'content/.git'))) {
      const { remote: portRemote, ...mine } = await state(root, env)
      const { remote: oracleRemote, ...rest } = gitPart(step.expected)
      expect(mine, label).toEqual(rest)
      expect(portRemote, label).toEqual(push === 'always' ? oracleRemote : remote)
      continue
    }
    const unsaved = await transition(moved)
    const expected = unsavedOf(step.expected.stderr)
    if (found.git === 'none') {
      // ReelForge: `add: [Errno 2] No such file or directory: 'git'`; here the lookup's line.
      expect(expected, label).toBe("add: [Errno 2] No such file or directory: 'git'")
      expect(unsaved, label).toBe(NO_GIT)
    } else if (push !== 'always' && expected?.startsWith('push: ')) expect(unsaved, label).toBeNull()
    else expect(unsaved, label).toBe(expected)
    const now = await state(root, env)
    const { remote: oracleRemote, ...rest } = gitPart(step.expected)
    const { remote: portRemote, ...mine } = now
    expect(mine, label).toEqual(rest)
    if (push === 'always') expect(portRemote, label).toEqual(oracleRemote)
    else expect(portRemote, label).toEqual(remote)
    remote = portRemote
    if (push === 'ask' && unsaved === null && found.git === 'real') expect(said.pop(), label).toBe(`${moved.cf}: committed, not pushed (push is ask): to push it, run forge-repository push ${moved.repo}`)
  }
  expect(said, found.case).toEqual([])
}

describe('the golden cases of ReelForge 0.16.0, push always (ReelForge)', () => {
  for (const found of cases.cases) it(found.case, () => replay(found, 'always'))
})

describe('the same commits with push never and ask, the remote untouched', () => {
  for (const found of cases.cases.filter((item) => item.git === 'real')) {
    it(`${found.case} (never)`, () => replay(found, 'never'))
    it(`${found.case} (ask)`, () => replay(found, 'ask'))
  }
})
