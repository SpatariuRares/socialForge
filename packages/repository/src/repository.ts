/**
 * The content repo (content/, usually a clone of its own): ReelForge's repository.py. `tracked`
 * says whether git knows a path; `commit` commits only the given paths with the given message
 * (the rest of content/, a half-done draft, stays as it is); `push` pushes HEAD to `main` of
 * origin. Each runs `git -C <repo> …` with the arguments ReelForge gives, and a failing step says
 * why in one string, `<step>: <git's stderr, else its stdout, stripped>`, as ReelForge's
 * `commit_and_push` returns it.
 */

import { spawn } from 'node:child_process'

/** The branch ReelForge pushes to. */
export const BRANCH = 'main'

/** What a git command gave. */
export interface Ran {
  status: number
  stdout: string
  stderr: string
}

/** Runs git: `argv` after the binary, with `env`; a test may give its own. */
export type GitRunner = (git: string, argv: readonly string[], env: NodeJS.ProcessEnv) => Promise<Ran>

/** The default runner: the binary with `argv`, its output captured as text. A binary that cannot
 * start throws, as Python's OSError. */
export const runGit: GitRunner = (git, argv, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(git, argv, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    child.on('error', reject)
    child.on('close', (code, signal) => resolve({ status: code ?? (signal ? 1 : 0), stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }))
  })

/** The git to run: its binary (packages/tool-lookup found it), its environment and its runner. */
export interface Git {
  path: string
  env?: NodeJS.ProcessEnv
  run?: GitRunner
}

// Python's str.strip(): the whitespace at both ends.
const strip = (text: string): string => text.replace(/^\s+|\s+$/g, '')

const ran = (git: Git, repo: string, step: readonly string[]): Promise<Ran> => (git.run ?? runGit)(git.path, ['-C', repo, ...step], git.env ?? process.env)

/** Whether git knows at least one file under `path` (relative to `repo`): `ls-files
 * --error-unmatch -- <path>`; false when git cannot start. It reads the index, so it answers the
 * same after the folder moved. */
export async function tracked(git: Git, repo: string, path: string): Promise<boolean> {
  try {
    return (await ran(git, repo, ['ls-files', '--error-unmatch', '--', path])).status === 0
  } catch {
    return false
  }
}

/** Runs the steps in order; null when every one succeeds, otherwise why the first one failed. */
async function steps(git: Git, repo: string, list: readonly (readonly string[])[]): Promise<string | null> {
  for (const step of list) {
    let done: Ran
    try {
      done = await ran(git, repo, step)
    } catch (error) {
      return `${step[0]}: ${error instanceof Error ? error.message : String(error)}`
    }
    if (done.status) return `${step[0]}: ${strip(done.stderr || done.stdout)}`
  }
  return null
}

/** Commits only `paths` (relative to `repo`) with `message`: `add -- <paths>`, then `commit -m
 * <message> -- <paths>`. Null when it went well, otherwise why, with the step that stopped. */
export function commit(git: Git, repo: string, paths: readonly string[], message: string): Promise<string | null> {
  return steps(git, repo, [
    ['add', '--', ...paths],
    ['commit', '-m', message, '--', ...paths],
  ])
}

/** Pushes HEAD to `main` of origin: `push origin HEAD:main`. Null when it went well, otherwise
 * `push: <why>`. */
export function push(git: Git, repo: string): Promise<string | null> {
  return steps(git, repo, [['push', 'origin', `HEAD:${BRANCH}`]])
}

/** ReelForge's commit_and_push: the commit, then the push. */
export async function commitAndPush(git: Git, repo: string, paths: readonly string[], message: string): Promise<string | null> {
  return (await commit(git, repo, paths, message)) ?? push(git, repo)
}
