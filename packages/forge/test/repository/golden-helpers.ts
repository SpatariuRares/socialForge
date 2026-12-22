// The cases of contracts/repository/golden/cases.json on disk: a root per case with its project,
// its content repo and its bare remote set up as ReelForge's were (the same git commands with the
// same fixed environment, so the same hashes), and the state of git read the same way. Used by
// this package's tests and by packages/content's.
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Case, CasesFile, GitState } from '../../../../contracts/repository/golden.ts'
import { runGit } from '../../src/repository/repository.ts'

/** The git of the machine, the one ReelForge ran when it wrote the cases. */
export const GIT = process.env.FORGE_TEST_GIT ?? '/usr/bin/git'

const roots: string[] = []

/** Removes every root made by `prepared`. */
export function cleanup(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
}

/** The fixed environment of git for the case at `root`: the cases' own, PATH kept. */
export function gitEnv(cases: CasesFile, root: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) if (!key.startsWith('GIT_')) env[key] = value
  for (const [key, value] of Object.entries(cases.git_env)) env[key] = value.replaceAll('<ROOT>', root)
  return env
}

async function git(argv: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<string> {
  const done = await runGit(GIT, ['-C', cwd, ...argv], env)
  if (done.status) throw new Error(`git ${argv.join(' ')} failed in ${cwd}: ${done.stderr}`)
  return done.stdout
}

function write(root: string, files: Record<string, string>, mode: Record<string, number> = {}): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, '..'), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  for (const [name, bits] of Object.entries(mode)) chmodSync(join(root, name), bits)
}

/** A new root with the case set up; the fake git written when the case has one. */
export async function prepared(cases: CasesFile, found: Case): Promise<{ root: string; env: NodeJS.ProcessEnv; fakeGit: string | null }> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'repository-golden-')))
  roots.push(root)
  const env = gitEnv(cases, root)
  write(root, found.files)
  for (const op of found.setup) {
    if ('write' in op) write(root, op.write, op.mode)
    else await git(op.git, join(root, op.cwd), env)
  }
  let fakeGit: string | null = null
  if (found.git === 'fake') {
    write(root, { 'fakebin/git': found.fake_git! }, { 'fakebin/git': 0o755 })
    fakeGit = join(root, 'fakebin/git')
  }
  return { root, env, fakeGit }
}

/** The state of git, as generate.py reads it, with <ROOT>. */
export async function state(root: string, env: NodeJS.ProcessEnv): Promise<GitState> {
  const content = join(root, 'content')
  const exists = await runGit(GIT, ['-C', content, 'rev-parse', '--git-dir'], env)
  if (exists.status || exists.stdout.trim() !== '.git') return {}
  const shown = (text: string): string => text.replaceAll(root, '<ROOT>')
  const found: GitState = {
    head: shown(await git(['show', '-s', '--format=%H%n%P%n%an <%ae> %aI%n%cn <%ce> %cI%n%B', 'HEAD'], content, env)),
    changed: shown(await git(['diff-tree', '--root', '--no-commit-id', '-r', '--name-status', '--no-renames', 'HEAD'], content, env)),
    tree: shown(await git(['ls-tree', '-r', 'HEAD'], content, env)),
    status: shown(await git(['status', '--porcelain=v1', '-uall'], content, env)),
  }
  try {
    found.remote = shown(await git(['for-each-ref', '--format=%(refname) %(objectname)'], join(root, 'remote.git'), env))
  } catch {}
  return found
}

/** The git part of an expected step. */
export function gitPart(expected: GitState): GitState {
  const { head, changed, tree, status, remote } = expected
  return Object.fromEntries(Object.entries({ head, changed, tree, status, remote }).filter(([, value]) => value !== undefined))
}

/** Why ReelForge did not save the move, from its stderr; null when it saved it. */
export function unsavedOf(stderr: string): string | null {
  const found = /^.*?: moved to [^/]+\/, but not saved \(([\s\S]*)\): save it by hand\n$/.exec(stderr)
  return found ? found[1]! : null
}
