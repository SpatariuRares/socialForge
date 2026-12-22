/**
 * The command line, `forge-repository push [<repo>]`: the push ReelForge does after each move
 * (`git -C <repo> push origin HEAD:main`), on its own, for the moves committed and not pushed
 * (`FORGE_PUSH=ask`, `never`). Without `<repo>`, the content folder of the project found from the
 * current folder. A stop is one line on stderr and exit 1; a wrong command line prints the usage,
 * exit 2.
 */

import { ConfigError, config as projectConfig, pypath } from '@social-forge/project'
import { RepositoryError } from './errors.ts'
import { NO_GIT, systemGit, type GitLookup } from './git.ts'
import { BRANCH, push, type GitRunner } from './repository.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Where the command runs and what the tests fix: the current folder, the environment of git,
 * how git is found and run. */
export interface Place {
  cwd: string
  env?: NodeJS.ProcessEnv
  lookup?: GitLookup
  run?: GitRunner
}

export const USAGE = `Usage: forge-repository push [<repo>]
         # git -C <repo> push origin HEAD:main, as ReelForge pushes after approve and
         # mark-published: the moves committed and not pushed (FORGE_PUSH=ask or never); without
         # <repo>, the content folder of the project (reelforge.toml from the current folder)
Git: FORGE_GIT, else the PATH of a login shell, else /opt/homebrew/bin, /usr/local/bin, /usr/bin, ~/.local/bin.`

const HELP = ['--help', '-h']

/** Runs the command line with `argv` (without node and the script) and returns its exit code. */
export async function main(argv: string[], io: Io, place: Place = { cwd: process.cwd() }): Promise<number> {
  if (argv.length && HELP.includes(argv[0]!)) {
    io.stdout(USAGE + '\n')
    return 0
  }
  if (argv[0] !== 'push' || argv.length > 2 || (argv[1] !== undefined && argv[1].startsWith('-'))) {
    if (argv[0] === 'push' && argv[1] !== undefined && HELP.includes(argv[1])) {
      io.stdout(USAGE + '\n')
      return 0
    }
    io.stderr(USAGE + '\n')
    return 2
  }
  try {
    const env = place.env ?? process.env
    const repo = argv[1] ?? projectConfig.load(place.cwd).content
    const absolute = pypath.resolve(repo, place.cwd)
    if (!pypath.exists(pypath.join(absolute, '.git'))) throw new RepositoryError(`${repo}: not a git repo of its own, nothing to push`)
    const path = await (place.lookup ?? systemGit({ env }))()
    if (path === null) throw new RepositoryError(NO_GIT)
    const failed = await push({ path, env, ...(place.run ? { run: place.run } : {}) }, absolute)
    if (failed !== null) throw new RepositoryError(failed)
    io.stdout(`${repo}: pushed to origin ${BRANCH}\n`)
    return 0
  } catch (error) {
    if (error instanceof RepositoryError) {
      io.stderr(error.message + '\n')
      return error.code
    }
    if (error instanceof ConfigError) {
      io.stderr(error.message + '\n')
      return 1
    }
    throw error
  }
}
