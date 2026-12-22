// The order of a lookup: the configured path (the caller's option, then its variable), the login
// shell's PATH (a fake SHELL here), then the known folders (temporary ones). The real tools are
// never found: every lookup has its own SHELL, folders and configured paths.
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { executable, find, locations, loginShell, ToolLookupError } from '../../src/util/tool-lookup.ts'

let tmp: string
beforeEach(() => void (tmp = realpathSync(mkdtempSync(join(tmpdir(), 'tool-lookup-')))))
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

function script(path: string, text = '#!/bin/sh\nexit 0\n'): string {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  chmodSync(path, 0o755)
  return path
}

/** A shell that answers `-lc 'command -v <tool>'` with `answer` (null: not found). */
const shell = (answer: string | null): string => script(join(tmp, 'shell'), `#!/bin/sh\n${answer === null ? 'exit 1' : `echo "${answer}"`}\n`)

describe('find', () => {
  it('takes the configured option first, over the variable', async () => {
    const option = script(join(tmp, 'option/git'))
    const variable = script(join(tmp, 'variable/git'))
    expect(await find({ name: 'git', variable: 'FORGE_GIT', configured: option, folders: [], env: { FORGE_GIT: variable, SHELL: shell(null) } })).toBe(option)
    expect(await find({ name: 'git', variable: 'FORGE_GIT', folders: [], env: { FORGE_GIT: ` ${variable} `, SHELL: shell(null) } })).toBe(variable)
  })

  it('stops on a configured path that is not an executable file, never passing it over', async () => {
    writeFileSync(join(tmp, 'git'), 'not executable')
    const other = script(join(tmp, 'bin/git'))
    await expect(find({ name: 'git', variable: 'FORGE_GIT', folders: [join(tmp, 'bin')], env: { FORGE_GIT: join(tmp, 'git'), SHELL: shell(other) } })).rejects.toThrow(
      new ToolLookupError(`FORGE_GIT is ${join(tmp, 'git')}, which is not an executable file: point it at git or unset it`),
    )
    await expect(find({ name: 'git', variable: 'FORGE_GIT', configured: join(tmp, 'missing'), folders: [], env: { SHELL: shell(null) } })).rejects.toThrow(
      `the configured git is ${join(tmp, 'missing')}, which is not an executable file: point it at git or unset it`,
    )
  })

  it('then asks the login shell, before the folders', async () => {
    const found = script(join(tmp, 'shellbin/git'))
    script(join(tmp, 'bin/git'))
    expect(await find({ name: 'git', variable: 'FORGE_GIT', folders: [join(tmp, 'bin')], env: { SHELL: shell(found) } })).toBe(found)
  })

  it('then the known folders, in order, with the file name given', async () => {
    const second = script(join(tmp, 'b/git.exe'))
    expect(await find({ name: 'git', variable: 'FORGE_GIT', folders: [join(tmp, 'a'), join(tmp, 'b')], file: 'git.exe', env: { SHELL: shell(null) } })).toBe(second)
    expect(await find({ name: 'git', variable: 'FORGE_GIT', folders: [join(tmp, 'a')], env: { SHELL: shell(null) } })).toBeNull()
  })
})

describe('the pieces', () => {
  it('takes from the login shell only an absolute executable path', async () => {
    expect(await loginShell('git', { SHELL: shell('git: aliased to something') })).toBeNull()
    expect(await loginShell('git', { SHELL: shell(join(tmp, 'nothing-there')) })).toBeNull()
    expect(await loginShell('git', { SHELL: join(tmp, 'no-shell') })).toBeNull()
  })

  it('lists the locations without repeats and knows an executable file', () => {
    expect(locations(['/a', '/b', '/a'], 'git')).toEqual(['/a/git', '/b/git'])
    writeFileSync(join(tmp, 'plain'), 'x')
    expect(executable(join(tmp, 'plain'))).toBe(false)
    expect(executable(script(join(tmp, 'run')))).toBe(true)
    expect(executable(tmp)).toBe(false)
  })
})
