/**
 * Replays every case of contracts/reader-test/golden/cases.json: each project is written to a
 * temporary folder, each step runs there (`forge-reader-test` for a command, guard or
 * readerSummary for a call) and everything must be ReelForge's to the byte: stdout, stderr, the
 * exit code, the files written and those removed. The time is the frozen one of the cases.
 */

import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { config, py } from '../../src/project/index.ts'
import type { CallStep, Case, CasesFile, CommandStep } from '../../../../contracts/reader-test/golden.ts'
import { guard, readerSummary } from '../../src/reader/choice.ts'
import { USAGE } from '../../src/carousel/cli.ts'
import { ReaderTestError } from '../../src/reader/errors.ts'
import { changes, cli, materialize, snapshot } from './helpers.ts'

const GOLDEN = new URL('../../../../contracts/reader-test/golden/cases.json', import.meta.url)
const cases = JSON.parse(readFileSync(GOLDEN, 'utf8')) as CasesFile

function called(step: CallStep, root: string): string {
  const before = process.cwd()
  process.chdir(root)
  try {
    const content = join(root, 'content')
    const out = join(root, 'out')
    const value = step.call === 'guard' ? (guard(step.cf, content, out, config.load(root)), null) : readerSummary(step.cf, out)
    return py.dumps({ value }, 2) + '\n'
  } catch (error) {
    if (!(error instanceof ReaderTestError)) throw error
    const type = step.call === 'guard' ? 'ReaderTestError' : 'PublicationError'
    return py.dumps({ error: { type, message: error.message.replaceAll(root, '<ROOT>') } }, 2) + '\n'
  } finally {
    process.chdir(before)
  }
}

async function replay(found: Case): Promise<void> {
  const root = materialize(found.files)
  try {
    for (const [n, step] of found.steps.entries()) {
      materialize(step.write ?? {}, root)
      for (const name of step.remove ?? []) rmSync(join(root, name))
      const before = snapshot(root)
      const where = `${found.case}, step ${n + 1}: ${'call' in step ? step.call : step.argv.join(' ')}`
      if ('call' in step) {
        const outcome = called(step, root)
        expect({ outcome, ...changes(before, snapshot(root), root) }, where).toEqual(step.expected)
        continue
      }
      const command = step as CommandStep
      const done = await cli(command.argv, join(root, found.cwd ?? ''), command.stdin ?? '')
      const stable = (text: string): string => text.replaceAll(root, '<ROOT>')
      const got = { stdout: stable(done.stdout), stderr: stable(done.stderr), exit: done.exit, ...changes(before, snapshot(root), root) }
      // Through reelforge (REELFORGE_SHIM=1) a wrong command line is ReelForge's, byte for byte.
      if (found.usage && process.env.REELFORGE_SHIM !== '1') {
        // ReelForge prints its usage line and exits 1; the port prints its own usage, exit 2.
        expect(command.expected.exit, where).toBe(1)
        expect(got, where).toEqual({ stdout: '', stderr: USAGE + '\n', exit: 2, written: command.expected.written, removed: command.expected.removed })
        continue
      }
      expect(got, where).toEqual(command.expected)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

for (const [group, list] of Object.entries(cases.groups)) {
  describe(group, () => {
    for (const found of list) it(found.case, () => replay(found))
  })
}
