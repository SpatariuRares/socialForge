// Where codex and agy are found: the configured path, then the login shell's PATH (a fake SHELL
// here), then the known locations under a fake HOME. The real codex and agy are never found: every
// lookup here has its own SHELL, HOME and configured paths.
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MediaGenError } from '../../src/images/errors.ts'
import { fixedTools, knownLocations, loginShell, systemTools } from '../../src/images/tools.ts'

let tmp: string
beforeEach(() => void (tmp = realpathSync(mkdtempSync(join(tmpdir(), 'media-gen-tools-')))))
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

function script(path: string, text = '#!/bin/sh\nexit 0\n'): string {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  chmodSync(path, 0o755)
  return path
}

/** A shell that answers `-lc 'command -v <tool>'` with `answer` (nothing: not found). */
function shell(answer: string | null): string {
  return script(join(tmp, 'shell'), `#!/bin/sh\n${answer === null ? 'exit 1' : `echo "${answer}"`}\n`)
}

describe('systemTools', () => {
  it('takes the configured option first, over FORGE_CODEX', async () => {
    const option = script(join(tmp, 'option/codex'))
    const variable = script(join(tmp, 'variable/codex'))
    const lookup = systemTools({ codex: option, env: { FORGE_CODEX: variable, SHELL: shell(null) }, home: tmp })
    expect(await lookup('codex')).toBe(option)
  })

  it('takes FORGE_CODEX and FORGE_AGY before the login shell', async () => {
    const codex = script(join(tmp, 'variable/codex'))
    const agy = script(join(tmp, 'variable/agy'))
    const other = script(join(tmp, 'shellbin/codex'))
    const lookup = systemTools({ env: { FORGE_CODEX: codex, FORGE_AGY: agy, SHELL: shell(other) }, home: tmp })
    expect(await lookup('codex')).toBe(codex)
    expect(await lookup('agy')).toBe(agy)
  })

  it('stops on a configured path that is not an executable file, never passing it over', async () => {
    writeFileSync(join(tmp, 'codex'), 'not executable')
    const fromVariable = systemTools({ env: { FORGE_CODEX: join(tmp, 'codex'), SHELL: shell(null) }, home: tmp })
    await expect(fromVariable('codex')).rejects.toThrow(new MediaGenError(`FORGE_CODEX is ${join(tmp, 'codex')}, which is not an executable file: point it at codex or unset it`))
    const fromOption = systemTools({ agy: join(tmp, 'missing'), env: { SHELL: shell(null) }, home: tmp })
    await expect(fromOption('agy')).rejects.toThrow(`the configured agy is ${join(tmp, 'missing')}, which is not an executable file: point it at agy or unset it`)
  })

  it('then asks the login shell', async () => {
    const found = script(join(tmp, 'shellbin/codex'))
    expect(await systemTools({ env: { SHELL: shell(found) }, home: tmp })('codex')).toBe(found)
  })

  it('takes from the login shell only an absolute executable path', async () => {
    expect(await loginShell('codex', { SHELL: shell('codex: aliased to something') })).toBeNull()
    expect(await loginShell('codex', { SHELL: shell(join(tmp, 'nothing-there')) })).toBeNull()
    expect(await loginShell('codex', { SHELL: join(tmp, 'no-shell') })).toBeNull()
  })

  it('then the known locations under HOME', async () => {
    const found = script(join(tmp, '.local/bin/agy'))
    expect(await systemTools({ env: { SHELL: shell(null) }, home: tmp })('agy')).toBe(found)
    const bun = script(join(tmp, '.bun/bin/codex'))
    expect(await systemTools({ env: { SHELL: shell(null) }, home: tmp })('codex')).toBe(bun)
  })

  it('finds nothing when the tool is nowhere', async () => {
    const lookup = systemTools({ env: { SHELL: shell(null) }, home: tmp })
    const found = await lookup('agy')
    // Only the system folders could still hold one: never the user's ~/.local/bin here.
    expect(found === null || found.startsWith('/opt/homebrew/bin/') || found.startsWith('/usr/local/bin/')).toBe(true)
  })
})

describe('knownLocations', () => {
  it('lists the install folders in order, npm and bun only for codex', () => {
    const env = { NPM_CONFIG_PREFIX: '/npm', BUN_INSTALL: '/bun' }
    expect(knownLocations('codex', env, '/home/u')).toEqual([
      '/opt/homebrew/bin/codex',
      '/usr/local/bin/codex',
      '/home/u/.local/bin/codex',
      '/npm/bin/codex',
      '/home/u/.npm-global/bin/codex',
      '/bun/bin/codex',
      '/home/u/.bun/bin/codex',
    ])
    expect(knownLocations('agy', env, '/home/u')).toEqual(['/opt/homebrew/bin/agy', '/usr/local/bin/agy', '/home/u/.local/bin/agy'])
  })
})

describe('fixedTools', () => {
  it('answers what it is given', async () => {
    const lookup = fixedTools({ codex: '/x/codex' })
    expect(await lookup('codex')).toBe('/x/codex')
    expect(await lookup('agy')).toBeNull()
  })
})
