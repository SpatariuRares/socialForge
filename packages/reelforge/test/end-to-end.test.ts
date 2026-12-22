/**
 * `reelforge approve` and `reelforge render` end to end through the shim, with what it plugs in:
 * packages/repository on the content repo cases of ReelForge 0.16.0 (the real git, push `always`
 * as ReelForge, then the default `ask`), and packages/render on a render case of ReelForge with
 * the fake HyperFrames and ffmpeg of the render golden cases. The whole suites of every package
 * run through the shim with `npm run test:compat`.
 */

import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { CasesFile as RenderCases } from '../../../contracts/render/golden.ts'
import type { CasesFile as RepositoryCases } from '../../../contracts/repository/golden.ts'
import { changes, fakes, materialize as renderRoot, snapshot as renderSnapshot } from '../../render/test/helpers.ts'
import { cleanup, GIT, gitPart, prepared, state } from '../../repository/test/golden-helpers.ts'
import { cli } from './helpers.ts'

afterAll(cleanup)

const repository = JSON.parse(readFileSync(new URL('../../../contracts/repository/golden/cases.json', import.meta.url), 'utf8')) as RepositoryCases
const render = JSON.parse(readFileSync(new URL('../../../contracts/render/golden/cases.json', import.meta.url), 'utf8')) as RenderCases

describe('reelforge approve and mark-published, with packages/repository', () => {
  for (const found of repository.cases.filter((item) => item.git === 'real')) {
    it(`${found.case} (FORGE_PUSH=always)`, async () => {
      const { root, env } = await prepared(repository, found)
      for (const step of found.steps) {
        const label = `${found.case}: ${step.argv.join(' ')}`
        const done = await cli(step.argv, root, { ...(env as Record<string, string>), FORGE_GIT: GIT, FORGE_PUSH: 'always' })
        expect(done.stdout.replaceAll(root, '<ROOT>'), label).toBe(step.expected.stdout)
        expect(done.stderr.replaceAll(root, '<ROOT>'), label).toBe(step.expected.stderr)
        expect(done.exit, label).toBe(step.expected.exit)
        expect(await state(root, env), label).toEqual(gitPart(step.expected))
      }
    })
  }

  it('commits without pushing by default (ask), naming the command, exit 0', async () => {
    const found = repository.cases.find((item) => item.case === 'the push fails: the remote rejects it')!
    const { root, env } = await prepared(repository, found)
    const { FORGE_PUSH: _, ...plain } = env as Record<string, string>
    const done = await cli(['approve', 'post'], root, { ...plain, FORGE_GIT: GIT })
    expect(done).toEqual({ stdout: 'post: moved to approved/\n', stderr: `post: committed, not pushed (push is ask): to push it, run forge-repository push ${root}/content\n`, exit: 0 })
    const { remote, ...mine } = await state(root, env)
    const { remote: _r, ...theirs } = gitPart(found.steps[0]!.expected)
    expect(mine).toEqual(theirs)
    expect(remote).toBe(found.before.remote)
  })
})

describe('reelforge render, with packages/render', () => {
  for (const name of ['render of the explainer', 'render of each piece']) {
    it(name, async () => {
      const found = render.commands.find((item) => item.case === name)!
      const root = renderRoot({ ...found.files, ...(found.port ?? {}) })
      for (const step of found.steps) {
        const label = `${name}: ${step.argv.join(' ')}`
        const calls: Parameters<typeof fakes>[1] = []
        const env = Object.fromEntries(Object.entries(step.env ?? {}).map(([key, value]) => [key, value.replaceAll('<ROOT>', root)]))
        const { hyperframes, runner, probe } = fakes(env, calls)
        const before = renderSnapshot(root)
        const done = await cli(step.argv, root, env, {
          render: { hyperframes, runner, probe, env: { ...env }, slideBase: (source) => `golden-base ${basename(source)}`, slideText: (text) => text.replaceAll(root, '<ROOT>') },
        })
        expect(done.stdout.replaceAll(root, '<ROOT>'), label).toBe(step.expected.stdout)
        expect(done.stderr.replaceAll(root, '<ROOT>'), label).toBe(step.expected.stderr)
        expect(done.exit, label).toBe(step.expected.exit)
        const { written } = changes(before, renderSnapshot(root), root)
        expect(Object.keys(written).sort(), label).toEqual(Object.keys(step.expected.written).sort())
        expect(JSON.parse(JSON.stringify(calls).replaceAll(root, '<ROOT>')), label).toEqual(step.expected.calls)
      }
    })
  }
})
