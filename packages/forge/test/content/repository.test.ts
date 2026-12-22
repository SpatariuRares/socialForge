/**
 * The golden cases of contracts/repository (ReelForge 0.16.0 with the real git) through
 * forge-content with packages/repository plugged in, push `always` as ReelForge: stdout, stderr
 * and the exit code are ReelForge's, and git is left as ReelForge left it (the commit hash, the
 * files it changed, the tree, the working tree, the refs of the remote). Without git ReelForge
 * says Python's OSError, the port its own line (contracts/repository, differences).
 */

import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import type { Case, CasesFile } from '../../../../contracts/repository/golden.ts'
import { fixedGit, gitTransition, NO_GIT } from '../../src/repository/index.ts'
import { cleanup, GIT, gitPart, prepared, state } from '../repository/golden-helpers.ts'
import { cli } from './helpers.ts'

const cases = JSON.parse(readFileSync(new URL('../../../../contracts/repository/golden/cases.json', import.meta.url), 'utf8')) as CasesFile
afterAll(cleanup)

async function replay(found: Case): Promise<void> {
  const { root, env, fakeGit } = await prepared(cases, found)
  const onTransition = gitTransition({ push: 'always', env, lookup: fixedGit(found.git === 'real' ? GIT : fakeGit) })
  for (const step of found.steps) {
    const label = `${found.case}: ${step.argv.join(' ')}`
    const done = await cli(step.argv, root, '', { onTransition })
    const expected = step.expected
    const stderr = found.git === 'none' ? expected.stderr.replace("add: [Errno 2] No such file or directory: 'git'", NO_GIT) : expected.stderr
    expect(done.stdout.replaceAll(root, '<ROOT>'), label).toBe(expected.stdout)
    expect(done.stderr.replaceAll(root, '<ROOT>'), label).toBe(stderr)
    expect(done.exit, label).toBe(expected.exit)
    expect(await state(root, env), label).toEqual(gitPart(expected))
  }
}

describe('the content repo cases of ReelForge 0.16.0, with packages/repository', () => {
  for (const found of cases.cases) it(found.case, () => replay(found))
})

describe('the forge-content bin', () => {
  it('plugs in the repository: approve in a content repo is committed, not pushed with the default ask, exit 0', async () => {
    const { spawnSync } = await import('node:child_process')
    const found = cases.cases.find((item) => item.case === 'publish a draft by hand')!
    const { root, env } = await prepared(cases, found)
    const bin = new URL('../../src/content/bin.ts', import.meta.url).pathname
    const before = await state(root, env)
    const { FORGE_PUSH: _, ...plain } = env
    const done = spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', bin, 'approve', 'post'], { cwd: root, env: { ...plain, FORGE_GIT: GIT }, encoding: 'utf8' })
    expect(done.stdout).toBe('post: moved to approved/\n')
    expect(done.stderr.replaceAll(root, '<ROOT>')).toBe('post: committed, not pushed (push is ask): to push it, run forge-repository push <ROOT>/content\n')
    expect(done.status).toBe(0)
    const after = await state(root, env)
    expect(after.head!.split('\n')[4]).toBe('post: approved')
    expect(after.remote).toBe(before.remote)
  })
})
