/**
 * Replays every case of contracts/content/golden/cases.json: each project is written to a
 * temporary folder, each step runs `forge-content` there with the fakes of the golden bootstrap,
 * and everything must be ReelForge's to the byte: stdout, stderr, the exit code, the files written
 * and those removed. The placeholders of delivery.json (`<SOURCE>`, `<MEDIA>`) are put back on
 * the port's side; `digests` pins the hash they stand for.
 */

import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Case, CasesFile } from '../../../../contracts/content/golden.ts'
import { USAGE } from '../../src/content/cli.ts'
import { digestOf } from '../../src/content/delivery.ts'
import { changes, cli, materialize, snapshot } from './helpers.ts'

const GOLDEN = new URL('../../../../contracts/content/golden/cases.json', import.meta.url)
const cases = JSON.parse(readFileSync(GOLDEN, 'utf8')) as CasesFile

/** delivery.json with its hashes as the golden cases keep them. */
function placeholders(written: Record<string, unknown>): Record<string, unknown> {
  for (const [name, data] of Object.entries(written)) {
    if (!name.endsWith('/delivery.json') && name !== 'delivery.json') continue
    if (typeof data !== 'string') continue
    written[name] = data.replace(/("source": )"[0-9a-f]{64}"/, '$1"<SOURCE>"').replace(/("(?:caption|carousel|reel|image)": )"[0-9a-f]{64}"/g, '$1"<MEDIA>"')
  }
  return written
}

/** What ReelForge printed, with the names of its commands as the port prints them. */
function ported(text: string): string {
  return text.replaceAll('`reelforge check ', '`forge-content check ')
}

async function replay(found: Case): Promise<void> {
  const root = materialize(found.files)
  try {
    for (const [n, step] of found.steps.entries()) {
      materialize(step.write ?? {}, root)
      for (const name of step.remove ?? []) rmSync(join(root, name))
      const before = snapshot(root)
      const where = `${found.case}, step ${n + 1}: ${step.argv.join(' ')}`
      const stdin = (step.stdin ?? '').replaceAll('<ROOT>', root)
      const done = await cli(step.argv, join(root, found.cwd ?? ''), stdin)
      const stable = (text: string): string => text.replaceAll(root, '<ROOT>')
      const { written, removed } = changes(before, snapshot(root), root)
      const got = { stdout: stable(done.stdout), stderr: stable(done.stderr), exit: done.exit, written: placeholders(written), removed }
      // Through reelforge (REELFORGE_SHIM=1) a wrong command line is ReelForge's, byte for byte.
      if (found.usage && process.env.REELFORGE_SHIM !== '1') {
        // ReelForge prints its command list and exits 1; the port prints its usage, exit 2.
        expect(step.expected.exit, where).toBe(1)
        expect(got, where).toEqual({ stdout: '', stderr: USAGE + '\n', exit: 2, written: step.expected.written, removed: step.expected.removed })
        continue
      }
      expect(got, where).toEqual({ ...step.expected, stderr: ported(step.expected.stderr) })
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

describe('digests', () => {
  for (const [n, vector] of cases.digests.entries()) {
    it(`vector ${n + 1}`, () => {
      const entries = vector.files.map(({ path, base64 }) => [path, Buffer.from(base64, 'base64')] as const)
      expect(digestOf(entries, vector.extra)).toBe(vector.digest)
    })
  }
})

for (const [group, list] of Object.entries(cases.groups)) {
  describe(group, () => {
    for (const found of list) it(found.case, () => replay(found))
  })
}
