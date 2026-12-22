/**
 * Every case of contracts/reelforge/golden/cases.json through `reelforge` (the shim) in process:
 * stdout, stderr, the exit code, the files written and removed must be ReelForge 0.16.0's, byte
 * for byte, with the differences listed in DIFFERENT (each one in contracts/reelforge, the
 * differences) checked as the port's own.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { Case, CasesFile } from '../../../../contracts/reelforge/golden.ts'
import { notPorted } from '../../src/cli/commands.ts'
import { caseEnv, changes, cleanup, cli, materialize, snapshot } from './helpers.ts'

const cases = JSON.parse(readFileSync(new URL('../../../../contracts/reelforge/golden/cases.json', import.meta.url), 'utf8')) as CasesFile
afterAll(cleanup)

/** The steps whose output is the port's own, by `<case>: <argv>`: what the port prints. */
const DIFFERENT: Record<string, { stderr: string; exit: number }> = {
  'record: record post': { stderr: notPorted('record') + '\n', exit: 1 },
  'record: record post --url=https://www.instagram.com/p/EXAMPLE/ --date=2026-12-16': { stderr: notPorted('record') + '\n', exit: 1 },
}

async function replay(found: Case): Promise<void> {
  const root = materialize(found.files)
  for (const step of found.steps) {
    const label = `${found.case}: ${step.argv.join(' ')}`
    const stdin = (step.stdin ?? '').replaceAll('<ROOT>', root)
    const before = snapshot(root)
    const done = await cli(step.argv, join(root, step.cwd ?? ''), caseEnv(root), { content: { stdin: async () => stdin } })
    const { written, removed } = changes(before, snapshot(root), root)
    const other = DIFFERENT[label]
    expect(done.stdout.replaceAll(root, '<ROOT>'), label).toBe(other ? '' : step.expected.stdout)
    expect(done.stderr.replaceAll(root, '<ROOT>'), label).toBe(other ? other.stderr : step.expected.stderr)
    expect(done.exit, label).toBe(other ? other.exit : step.expected.exit)
    expect(written, label).toEqual(other ? {} : step.expected.written)
    expect(removed, label).toEqual(other ? [] : step.expected.removed)
  }
}

describe('the cases of ReelForge 0.16.0 through reelforge', () => {
  for (const found of cases.cases) it(found.case, () => replay(found))
})
