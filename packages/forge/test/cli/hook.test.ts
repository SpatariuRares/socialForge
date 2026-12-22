/**
 * The plugin hook registration of this package (hooks/hooks.json, hooks/check-post.sh): the same
 * registration as ReelForge 0.16.0's, the script on the compiled bin, with ReelForge's exits:
 * 0 and silent outside a copy.json or facts.json or on a post that holds, 2 on broken rules, 2
 * with one message when the bin is not there.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import type { CasesFile } from '../../../../contracts/reelforge/golden.ts'
import { cleanup, materialize } from './helpers.ts'

afterAll(cleanup)
const HOOKS = fileURLToPath(new URL('../../hooks/', import.meta.url))
const SCRIPT = join(HOOKS, 'check-post.sh')
const BIN = fileURLToPath(new URL('../../dist/cli/bin.js', import.meta.url))
const cases = JSON.parse(readFileSync(new URL('../../../../contracts/reelforge/golden/cases.json', import.meta.url), 'utf8')) as CasesFile

const hook = (payload: string, env: Record<string, string> = {}) => spawnSync('bash', [SCRIPT], { input: payload, encoding: 'utf8', env: { ...process.env, ...env } })

describe('hooks.json', () => {
  it('registers check-post.sh after Write, Edit and MultiEdit, as ReelForge does', () => {
    const found = JSON.parse(readFileSync(join(HOOKS, 'hooks.json'), 'utf8'))
    expect(found.hooks.PostToolUse).toEqual([{ matcher: 'Write|Edit|MultiEdit', hooks: [{ type: 'command', command: '"${CLAUDE_PLUGIN_ROOT}"/hooks/check-post.sh', timeout: 90 }] }])
  })
})

describe('check-post.sh', () => {
  it('lets pass, silent, a payload that is not a copy.json or facts.json', () => {
    const done = hook('{"tool_input": {"file_path": "/x/notes.md"}}', { REELFORGE_BIN: '/nowhere.js' })
    expect([done.status, done.stdout, done.stderr]).toEqual([0, '', ''])
  })

  it('says the bin is missing, exit 2', () => {
    const done = hook('{"tool_input": {"file_path": "/x/copy.json"}}', { REELFORGE_BIN: '/nowhere.js' })
    expect(done.status).toBe(2)
    expect(done.stderr).toContain('the reelforge command of packages/reelforge is not built (/nowhere.js)')
  })

  it.runIf(existsSync(BIN))('runs reelforge hook-check: 0 on a post that holds, 2 on broken rules', () => {
    const root = materialize(cases.cases.find((found) => found.case === 'hook-check')!.files)
    const file = join(root, 'content/drafts/post/copy.json')
    const payload = JSON.stringify({ tool_input: { file_path: file }, cwd: root })
    const good = hook(payload)
    expect([good.status, good.stderr]).toEqual([0, ''])
    writeFileSync(file, JSON.stringify({ format: 'explainer', name: 'x' }))
    const bad = hook(payload)
    expect(bad.status).toBe(2)
    expect(bad.stderr).not.toBe('')
  })
})
