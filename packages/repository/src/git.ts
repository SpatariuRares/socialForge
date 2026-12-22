/**
 * Where git is, as packages/media-gen finds codex and agy (packages/tool-lookup): the configured
 * path (the `git` option, a setting of the app, else FORGE_GIT), then the PATH of a login shell,
 * then the known folders: /opt/homebrew/bin, /usr/local/bin, /usr/bin, ~/.local/bin (on Windows
 * Git for Windows' `C:\Program Files\Git\cmd\git.exe`). ReelForge runs `git` from the PATH of the
 * process; a command launched from a desktop app does not get the shell's PATH, hence the order.
 */

import { homedir } from 'node:os'
import { join, win32 } from 'node:path'
import { find, ToolLookupError } from '@social-forge/tool-lookup'
import { RepositoryError } from './errors.ts'

/** The variable of the configured path of git. */
export const CONFIGURED = 'FORGE_GIT'

/** The line when git is nowhere. */
export const NO_GIT = `git is not installed or not found: install it, or set ${CONFIGURED} to its path`

/** Finds git: its absolute path, or null when it is nowhere. */
export type GitLookup = () => Promise<string | null>

export interface GitOptions {
  /** The configured path, over FORGE_GIT. */
  git?: string
  env?: NodeJS.ProcessEnv
  home?: string
  platform?: NodeJS.Platform
  /** How long the login shell may take, in milliseconds. */
  shellTimeout?: number
}

/** The known folders of git, in order. */
export function knownFolders(home: string = homedir(), platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  if (platform === 'win32') {
    const programs = env.ProgramFiles?.trim() || 'C:\\Program Files'
    return [win32.join(programs, 'Git', 'cmd'), win32.join(programs, 'Git', 'bin')]
  }
  return ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', join(home, '.local', 'bin')]
}

/** The lookup of the system, in the order above. A configured path that is not an executable
 * file stops with RepositoryError, it is never passed over. */
export function systemGit(options: GitOptions = {}): GitLookup {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  return async () => {
    try {
      return await find({
        name: 'git',
        variable: CONFIGURED,
        configured: options.git,
        folders: knownFolders(options.home ?? homedir(), platform, env),
        ...(platform === 'win32' ? { file: 'git.exe' } : {}),
        env,
        ...(options.shellTimeout !== undefined ? { shellTimeout: options.shellTimeout } : {}),
      })
    } catch (error) {
      if (error instanceof ToolLookupError) throw new RepositoryError(error.message)
      throw error
    }
  }
}

/** A lookup with a fixed answer, for tests. */
export function fixedGit(path: string | null): GitLookup {
  return async () => path
}
