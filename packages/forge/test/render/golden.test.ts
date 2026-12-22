/**
 * Replays every case of contracts/render/golden/cases.json: each project is written to a
 * temporary folder (with `port`, the TypeScript twins of the test brand pack in place of the
 * Python ones), the `forge-render` steps run there with the fakes of the golden bootstrap, and
 * everything must be ReelForge's to the byte: stdout, stderr, the exit code, every file of the
 * staged projects and of the render, the files removed, and the commands given to HyperFrames,
 * ffmpeg and ffprobe.
 */

import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import type { CasesFile, CommandCase } from '../../../../contracts/render/golden.ts'
import { USAGE } from '../../src/render/cli.ts'
import { changes, cleanup, cli, materialize, snapshot } from './helpers.ts'

// RENDER_GOLDEN: another file of the same shape, for a direct comparison with a fresh run of the
// oracle on other projects.
const GOLDEN = process.env.RENDER_GOLDEN ? pathToFileURL(process.env.RENDER_GOLDEN) : new URL('../../../../contracts/render/golden/cases.json', import.meta.url)
const cases = JSON.parse(readFileSync(GOLDEN, 'utf8')) as CasesFile

afterAll(cleanup)

// What differs by nature between the two engines, compared without it: the zip of a delivery
// (the times of its files) and the fingerprints of delivery.json (digests of the engine code).
function masked(name: string, data: unknown): unknown {
  if (name.endsWith('.zip')) return '<zip>'
  if (name.endsWith('delivery.json') && typeof data === 'string') return data.replace(/[0-9a-f]{64}/g, '<sha256>')
  return data
}

async function replay(found: CommandCase): Promise<void> {
  const root = materialize({ ...found.files, ...(found.port ?? {}) })
  for (const step of found.steps) {
    const env = Object.fromEntries(Object.entries(step.env ?? {}).map(([key, value]) => [key, value.replaceAll('<ROOT>', root)]))
    const before = snapshot(root)
    const done = await cli(step.argv, root, env)
    const { written, removed } = changes(before, snapshot(root), root)
    const expected = step.expected
    const label = `${found.case}: ${step.argv.join(' ')}`
    // ReelForge prints its whole help and exits 1 on an unknown piece; forge-render prints its
    // usage and exits 2, as the other packages do.
    if (expected.stderr.startsWith('The engine command line') && process.env.REELFORGE_SHIM !== '1') {
      expect(done.exit, label).toBe(2)
      expect(done.stderr, label).toBe(USAGE + '\n')
    } else {
      expect(done.stderr.replaceAll(root, '<ROOT>'), label).toBe(expected.stderr)
      expect(done.exit, label).toBe(expected.exit)
    }
    expect(done.stdout.replaceAll(root, '<ROOT>'), label).toBe(expected.stdout)
    expect(Object.keys(written).sort(), label).toEqual(Object.keys(expected.written).sort())
    for (const [name, data] of Object.entries(expected.written)) expect(masked(name, written[name]), `${label}: ${name}`).toEqual(masked(name, data))
    expect(removed, label).toEqual(expected.removed)
    const calls = done.calls.map((call) => JSON.parse(JSON.stringify(call).replaceAll(root, '<ROOT>')))
    expect(calls, label).toEqual(expected.calls)
  }
}

describe('the golden cases of ReelForge 0.16.0', () => {
  for (const found of cases.commands) it(found.case, () => replay(found))
})
