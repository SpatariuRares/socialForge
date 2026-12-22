/**
 * Replays every case of contracts/compose/golden/cases.json: each project is written to a
 * temporary folder (with `port`, the TypeScript `cover.art` in place of the Python one), the call
 * or the `forge-compose` steps run there with the fakes of the golden bootstrap, and everything
 * must be ReelForge's to the byte: the Scene Plans as json.dumps writes them, stdout, stderr, the
 * exit code, the files written and those removed.
 */

import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { composed, ModelsError, openScope } from '../../src/models/index.ts'
import { AssetsReadError } from '../../src/assets/index.ts'
import { py, pyjson } from '../../src/project/index.ts'
import { describe, expect, it } from 'vitest'
import type { CasesFile, CommandCase, LibraryCase, LibraryExpected } from '../../../../contracts/compose/golden.ts'
import { stageCover } from '../../src/compose/cover.ts'
import { ComposeError } from '../../src/compose/errors.ts'
import * as plans from '../../src/compose/plans.ts'
import * as reference from '../../src/compose/reference.ts'
import * as three from '../../src/compose/three.ts'
import { changes, cli, fakeRenderer, materialize, plainPlans, snapshot } from './helpers.ts'

// COMPOSE_GOLDEN: another file of the same shape, for a direct comparison with a fresh run of the
// oracle on other projects.
const GOLDEN = process.env.COMPOSE_GOLDEN ? pathToFileURL(process.env.COMPOSE_GOLDEN) : new URL('../../../../contracts/compose/golden/cases.json', import.meta.url)
const text = readFileSync(GOLDEN, 'utf8')
const cases = JSON.parse(text) as CasesFile
// The same file read as Python reads it (ints and floats apart), for the Scene Plans as text.
const exact = new Map(
  (pyjson.loads(text) as py.PyDict).get('plans') instanceof Array
    ? ((pyjson.loads(text) as py.PyDict).get('plans') as py.PyDict[]).map((found) => [found.get('case') as string, (found.get('expected') as py.PyDict).get('result')])
    : [],
)
const THREE_USAGE = 'three check, three preview <model> [control=value…]\n'

async function called(found: LibraryCase, root: string): Promise<unknown> {
  const call = JSON.parse(JSON.stringify(found.call).replaceAll('<ROOT>', root)) as LibraryCase['call']
  const scope = await openScope(root, { cwd: root, warn: () => {} })
  const content = scope.config.content
  if (call.fn === 'plans') {
    const post = composed(call.cf!, scope, content)
    const asked: py.Json[] = []
    const music = (seconds: py.Json & (number | bigint)): string => {
      asked.push(seconds)
      return `/music/${py.str(seconds)}.mp3`
    }
    const got = await plans.of(call.cf!, post, content, call.formats!, scope, { music: call.music ? music : null, cwd: root })
    return JSON.parse(py.dumps({ plans: plainPlans(got), music: asked }))
  }
  if (call.fn === 'cover') {
    const post = composed(call.cf!, scope, content)
    const planned = await plans.of(call.cf!, post, content, ['carousel'], scope, { cwd: root })
    mkdirSync(join(call.project!, 'assets'), { recursive: true })
    await stageCover(call.project!, post, planned.carousel!.sources!.cover)
    return 'staged'
  }
  if (call.fn === 'files') return three.files(scope.brand.three!)
  if (call.fn === 'staged_files') return three.stagedFiles(call.folder!)
  return reference.differences(scope, fakeRenderer(root, () => {}))
}

/** The plans as text, compared as text: json.dumps of the oracle against py.dumps of the port. */
async function outcome(found: LibraryCase, root: string): Promise<Omit<LibraryExpected, 'stderr' | 'written' | 'removed'> & { plansText?: string }> {
  try {
    const result = await called(found, root)
    return { result }
  } catch (error) {
    if (error instanceof AssetsReadError || error instanceof ModelsError || error instanceof ComposeError) return { stop: error.message.replaceAll(root, '<ROOT>') }
    if (error instanceof Error) return { raised: error.name, text: error.message.replaceAll(root, '<ROOT>') }
    throw error
  }
}

async function library(found: LibraryCase): Promise<void> {
  const root = materialize({ ...found.files, ...(found.port ?? {}) })
  const before = snapshot(root)
  const cwd = process.cwd()
  process.chdir(root)
  try {
    const got = await outcome(found, root)
    const stable = 'result' in got ? JSON.parse(JSON.stringify(got).replaceAll(root, '<ROOT>')) : got
    const { written, removed } = changes(before, snapshot(root), root)
    const { stderr: _stderr, written: oracleWritten, removed: oracleRemoved, ...expected } = found.expected
    // The port's cover.art is named by its file, the oracle's by its Python module.
    const art = (files: Record<string, unknown>): string | undefined => /\nart = "([^"]+)"/.exec(String(files['brand/brand.toml'] ?? ''))?.[1]
    const [oracleArt, portArt] = [art(found.files), art(found.port ?? {})]
    if (oracleArt && portArt && expected.text) expected.text = expected.text.replace(`«${oracleArt}»`, `«${portArt}»`)
    expect(stable).toEqual(expected)
    expect({ written, removed }).toEqual({ written: oracleWritten, removed: oracleRemoved })
  } finally {
    process.chdir(cwd)
    rmSync(root, { recursive: true, force: true })
  }
}

/** The plans of the oracle, as text: its json.dumps, exactly. */
async function plansText(found: LibraryCase): Promise<void> {
  if (!('result' in found.expected)) return
  const root = materialize({ ...found.files, ...(found.port ?? {}) })
  const cwd = process.cwd()
  process.chdir(root)
  try {
    const scope = await openScope(root, { cwd: root, warn: () => {} })
    const post = composed(found.call.cf!, scope, scope.config.content)
    const asked: py.Json[] = []
    const music = (seconds: number | bigint): string => {
      asked.push(seconds)
      return `/music/${py.str(seconds)}.mp3`
    }
    const got = await plans.of(found.call.cf!, post, scope.config.content, found.call.formats!, scope, { music: found.call.music ? music : null, cwd: root })
    const oracle = py.dumps({ result: exact.get(found.case) })
    const port = py.dumps({ result: { plans: plainPlans(got), music: asked } }).replaceAll(root, '<ROOT>')
    expect(port).toBe(oracle)
  } finally {
    process.chdir(cwd)
    rmSync(root, { recursive: true, force: true })
  }
}

async function commands(found: CommandCase): Promise<void> {
  const root = materialize({ ...found.files, ...(found.port ?? {}) })
  try {
    for (const [n, step] of found.steps.entries()) {
      const before = snapshot(root)
      const where = `${found.case}, step ${n + 1}: ${step.argv.join(' ')}`
      const done = await cli(step.argv, join(root, found.cwd ?? ''))
      const stable = (text: string): string => text.replaceAll(root, '<ROOT>')
      const { written, removed } = changes(before, snapshot(root), root)
      const got = { stdout: stable(done.stdout), stderr: stable(done.stderr), exit: done.exit, written, removed }
      // A wrong `three` command line is a usage error here: exit 2, the same line.
      // Through reelforge (REELFORGE_SHIM=1) it is ReelForge's exit 1.
      const exit = step.expected.stderr === THREE_USAGE && process.env.REELFORGE_SHIM !== '1' ? 2 : step.expected.exit
      expect(got, where).toEqual({ ...step.expected, exit })
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

for (const group of ['plans', 'cover', 'three', 'differences'] as const) {
  describe(group, () => {
    it.each(cases[group].map((found) => [found.case, found] as const))('%s', async (_, found) => library(found))
  })
}

describe('plans, as text', () => {
  it.each(cases.plans.map((found) => [found.case, found] as const))('%s', async (_, found) => plansText(found))
})

describe('commands', () => {
  it.each(cases.commands.map((found) => [found.case, found] as const))('%s', async (_, found) => commands(found))
})
