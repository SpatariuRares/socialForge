// The pieces: where git is found (FORGE_GIT, a login shell, the known folders), the push setting,
// the git commands given (ReelForge's argv), what each failure says, and forge-repository push on
// a real content repo with a local bare remote.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CasesFile } from '../../../../contracts/repository/golden.ts'
import { main, USAGE } from '../../src/repository/cli.ts'
import { fixedGit, knownFolders, NO_GIT, systemGit } from '../../src/repository/git.ts'
import { DEFAULT_PUSH, pushMode } from '../../src/repository/push.ts'
import { commitAndPush, tracked, type GitRunner } from '../../src/repository/repository.ts'
import { gitTransition } from '../../src/repository/transition.ts'
import { cleanup, GIT, prepared, state } from './golden-helpers.ts'

const cases = JSON.parse(readFileSync(new URL('../../../../contracts/repository/golden/cases.json', import.meta.url), 'utf8')) as CasesFile
afterAll(cleanup)

let tmp: string
beforeEach(() => void (tmp = realpathSync(mkdtempSync(join(tmpdir(), 'repository-')))))
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

function script(path: string, text = '#!/bin/sh\nexit 0\n'): string {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  chmodSync(path, 0o755)
  return path
}
const shell = (answer: string | null): string => script(join(tmp, 'shell'), `#!/bin/sh\n${answer === null ? 'exit 1' : `echo "${answer}"`}\n`)

/** A runner that records the argv and answers from `answers` (by the step after -C <repo>). */
function recording(answers: Record<string, { status: number; stdout?: string; stderr?: string }> = {}): { run: GitRunner; calls: string[][] } {
  const calls: string[][] = []
  const run: GitRunner = async (git, argv) => {
    calls.push([git, ...argv])
    const answer = answers[argv[2]!] ?? { status: 0 }
    return { status: answer.status, stdout: answer.stdout ?? '', stderr: answer.stderr ?? '' }
  }
  return { run, calls }
}

const EVENT = { cf: 'post', repo: '/r/content', old: 'drafts/post', new: 'approved/post', message: 'post: approved' }

describe('where git is', () => {
  it('is the configured option first, then FORGE_GIT, before the login shell', async () => {
    const option = script(join(tmp, 'option/git'))
    const variable = script(join(tmp, 'variable/git'))
    const other = script(join(tmp, 'shellbin/git'))
    expect(await systemGit({ git: option, env: { FORGE_GIT: variable, SHELL: shell(other) }, home: tmp })()).toBe(option)
    expect(await systemGit({ env: { FORGE_GIT: variable, SHELL: shell(other) }, home: tmp })()).toBe(variable)
  })

  it('is the login shell, then the known folders', async () => {
    const other = script(join(tmp, 'shellbin/git'))
    expect(await systemGit({ env: { SHELL: shell(other) }, home: tmp })()).toBe(other)
    expect(knownFolders('/home/a', 'darwin')).toEqual(['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/home/a/.local/bin'])
    expect(knownFolders('/home/a', 'win32', {})).toEqual(['C:\\Program Files\\Git\\cmd', 'C:\\Program Files\\Git\\bin'])
    const local = script(join(tmp, '.local/bin/git'))
    const found = await systemGit({ env: { SHELL: shell(null) }, home: tmp })()
    // A system git may come first (/usr/bin/git): never the user's own folders here.
    expect([local, '/opt/homebrew/bin/git', '/usr/local/bin/git', '/usr/bin/git']).toContain(found)
  })

  it('stops on a configured path that is not an executable file', async () => {
    const transition = gitTransition({ env: { FORGE_GIT: join(tmp, 'nothing'), SHELL: shell(null) }, push: 'never' })
    expect(await transition(EVENT)).toBe(`FORGE_GIT is ${join(tmp, 'nothing')}, which is not an executable file: point it at git or unset it`)
  })

  it('missing everywhere: the move is not saved, with one line', async () => {
    expect(await gitTransition({ lookup: fixedGit(null), push: 'always' })(EVENT)).toBe(NO_GIT)
    expect(NO_GIT).toBe('git is not installed or not found: install it, or set FORGE_GIT to its path')
  })
})

describe('the push setting', () => {
  it('is the option, then FORGE_PUSH, then the default', () => {
    expect(DEFAULT_PUSH).toBe('ask')
    expect(pushMode(undefined, {})).toBe('ask')
    expect(pushMode(undefined, { FORGE_PUSH: ' always ' })).toBe('always')
    expect(pushMode('never', { FORGE_PUSH: 'always' })).toBe('never')
  })

  it('stops on another value, before git runs', async () => {
    expect(() => pushMode(undefined, { FORGE_PUSH: 'sometimes' })).toThrow('FORGE_PUSH is "sometimes": set it to never, ask or always')
    expect(() => pushMode('yes', {})).toThrow('the push setting is "yes": it is never, ask or always')
    const { run, calls } = recording()
    expect(await gitTransition({ env: { FORGE_PUSH: 'sometimes' }, lookup: fixedGit('/bin/git'), run })(EVENT)).toBe('FORGE_PUSH is "sometimes": set it to never, ask or always')
    expect(calls).toEqual([])
  })
})

describe('the git commands', () => {
  it("are ReelForge's: ls-files, add and commit of the paths, push origin HEAD:main", async () => {
    const { run, calls } = recording()
    expect(await gitTransition({ push: 'always', lookup: fixedGit('/bin/git'), run })(EVENT)).toBeNull()
    expect(calls).toEqual([
      ['/bin/git', '-C', '/r/content', 'ls-files', '--error-unmatch', '--', 'drafts/post'],
      ['/bin/git', '-C', '/r/content', 'add', '--', 'drafts/post', 'approved/post'],
      ['/bin/git', '-C', '/r/content', 'commit', '-m', 'post: approved', '--', 'drafts/post', 'approved/post'],
      ['/bin/git', '-C', '/r/content', 'push', 'origin', 'HEAD:main'],
    ])
  })

  it('commit only the new folder of a path git does not track, and never push with never', async () => {
    const { run, calls } = recording({ 'ls-files': { status: 1, stderr: "error: pathspec 'drafts/post' did not match" } })
    expect(await gitTransition({ push: 'never', lookup: fixedGit('/bin/git'), run })(EVENT)).toBeNull()
    expect(calls.map((call) => call.slice(3, 5))).toEqual([['ls-files', '--error-unmatch'], ['add', '--'], ['commit', '-m']])
    expect(calls[1]).toEqual(['/bin/git', '-C', '/r/content', 'add', '--', 'approved/post'])
  })

  it('say the step that failed, with stderr, else stdout, stripped', async () => {
    const git = { path: '/bin/git', run: recording({ commit: { status: 1, stdout: '\nnothing to commit\n' } }).run }
    expect(await commitAndPush(git, '/r', ['a'], 'm')).toBe('commit: nothing to commit')
    const pushing = { path: '/bin/git', run: recording({ push: { status: 1, stdout: 'x', stderr: '  rejected  \n' } }).run }
    expect(await commitAndPush(pushing, '/r', ['a'], 'm')).toBe('push: rejected')
  })

  it('a git that cannot start: not tracked, and the add fails with the error', async () => {
    const git = { path: join(tmp, 'no-git') }
    expect(await tracked(git, tmp, 'x')).toBe(false)
    expect(await commitAndPush(git, tmp, ['x'], 'm')).toMatch(/^add: spawn .*no-git ENOENT$/)
  })

  it('ask: the commit, no push, one line with the command', async () => {
    const { run, calls } = recording()
    const said: string[] = []
    expect(await gitTransition({ lookup: fixedGit('/bin/git'), run, env: {}, say: (line) => said.push(line) })(EVENT)).toBeNull()
    expect(calls.map((call) => call[3])).toEqual(['ls-files', 'add', 'commit'])
    expect(said).toEqual(['post: committed, not pushed (push is ask): to push it, run forge-repository push /r/content'])
  })
})

describe('forge-repository push', () => {
  const io = () => {
    const out = { stdout: '', stderr: '' }
    return { out, io: { stdout: (text: string) => void (out.stdout += text), stderr: (text: string) => void (out.stderr += text) } }
  }

  it('pushes a commit left by ask, then says the push failed when the remote is gone', async () => {
    const found = cases.cases.find((item) => item.case === 'approve a draft git never tracked')!
    const { root, env } = await prepared(cases, found)
    const transition = gitTransition({ push: 'ask', env, lookup: fixedGit(GIT), say: () => {} })
    mkdirSync(join(root, 'content/approved'), { recursive: true })
    const { renameSync } = await import('node:fs')
    renameSync(join(root, 'content/drafts/post'), join(root, 'content/approved/post'))
    expect(await transition({ cf: 'post', repo: join(root, 'content'), old: 'drafts/post', new: 'approved/post', message: 'post: approved' })).toBeNull()
    const before = await state(root, env)
    expect(before.remote).not.toContain(before.head!.slice(0, 40))
    const a = io()
    expect(await main(['push'], a.io, { cwd: root, env, lookup: fixedGit(GIT) })).toBe(0)
    expect(a.out).toEqual({ stdout: `${join(root, 'content')}: pushed to origin main\n`, stderr: '' })
    expect((await state(root, env)).remote).toBe(`refs/heads/main ${before.head!.slice(0, 40)}\n`)
    rmSync(join(root, 'remote.git'), { recursive: true })
    const b = io()
    expect(await main(['push', 'content'], b.io, { cwd: root, env, lookup: fixedGit(GIT) })).toBe(1)
    expect(b.out.stderr).toMatch(/^push: fatal: '..\/remote.git' does not appear to be a git repository\n/)
  })

  it('stops on a folder that is not a repo, without git, without a project', async () => {
    const a = io()
    expect(await main(['push', tmp], a.io, { cwd: tmp, lookup: fixedGit(GIT) })).toBe(1)
    expect(a.out.stderr).toBe(`${tmp}: not a git repo of its own, nothing to push\n`)
    mkdirSync(join(tmp, '.git'))
    const b = io()
    expect(await main(['push', tmp], b.io, { cwd: tmp, lookup: fixedGit(null) })).toBe(1)
    expect(b.out.stderr).toBe(NO_GIT + '\n')
    const c = io()
    expect(await main(['push'], c.io, { cwd: join(tmp, '.git'), lookup: fixedGit(GIT) })).toBe(1)
    expect(c.out.stderr).toMatch(/^reelforge.toml is missing/)
  })

  it('prints its usage: exit 0 with --help, 2 on a wrong command line', async () => {
    for (const argv of [['--help'], ['push', '--help'], ['-h']]) {
      const a = io()
      expect(await main(argv, a.io, { cwd: tmp })).toBe(0)
      expect(a.out.stdout).toBe(USAGE + '\n')
    }
    for (const argv of [[], ['pull'], ['push', 'a', 'b'], ['push', '--force']]) {
      const a = io()
      expect(await main(argv, a.io, { cwd: tmp })).toBe(2)
      expect(a.out.stderr).toBe(USAGE + '\n')
    }
  })
})
