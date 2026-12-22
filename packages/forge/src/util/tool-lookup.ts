/**
 * @social-forge/tool-lookup: where a command-line tool is that the engine runs and never bundles
 * (codex and agy for packages/media-gen, git for packages/repository). A command launched from a
 * desktop app does not get the PATH of the user's shell, so a tool is looked up in this order:
 *
 * 1. the configured path: an option of the caller, else its environment variable (FORGE_CODEX,
 *    FORGE_AGY, FORGE_GIT); a configured path that is not an executable file stops with one line,
 *    it is never passed over;
 * 2. the PATH of a login shell: `$SHELL -lc 'command -v <name>'` (`/bin/sh` without SHELL);
 * 3. the known folders the caller gives, in order.
 *
 * Missing everywhere, the lookup gives null and the caller says what to do in its own line. No
 * dependencies.
 */

import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { join } from 'node:path'

/** A configured path that is not an executable file. */
export class ToolLookupError extends Error {
  override name = 'ToolLookupError'
}

/** An executable file. */
export function executable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** The path a login shell finds for `name`: `$SHELL -lc 'command -v <name>'`; null when it finds
 * none, fails or takes longer than `timeout` milliseconds. Only an absolute path to an executable
 * file counts (an alias or a function does not). */
export function loginShell(name: string, env: NodeJS.ProcessEnv = process.env, timeout = 10_000): Promise<string | null> {
  const shell = env.SHELL?.trim() || '/bin/sh'
  return new Promise((done) => {
    let out = ''
    let child
    try {
      child = spawn(shell, ['-lc', `command -v ${name}`], { stdio: ['ignore', 'pipe', 'ignore'], env, timeout })
    } catch {
      return done(null)
    }
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child.on('error', () => done(null))
    child.on('close', (code) => {
      const found = out.trim().split('\n').pop()?.trim() ?? ''
      done(code === 0 && found.startsWith('/') && executable(found) ? found : null)
    })
  })
}

export interface Lookup {
  /** The name of the tool, as a login shell finds it and as the known folders hold it. */
  name: string
  /** The environment variable of its configured path (FORGE_GIT). */
  variable: string
  /** The configured path given by the caller (an option, a setting), over the variable. */
  configured?: string | undefined
  /** The folders where it is usually installed, in order. */
  folders: readonly string[]
  /** The file name inside a folder, when it is not `name` (git.exe). */
  file?: string
  env?: NodeJS.ProcessEnv
  /** How long the login shell may take, in milliseconds. */
  shellTimeout?: number
}

/** The tool's absolute path, in the order above; null when it is nowhere. A configured path
 * that is not an executable file throws ToolLookupError:
 * `FORGE_GIT is <path>, which is not an executable file: point it at git or unset it`
 * (`the configured git is …` for the caller's option). */
export async function find(lookup: Lookup): Promise<string | null> {
  const env = lookup.env ?? process.env
  const configured = lookup.configured ?? (env[lookup.variable]?.trim() || undefined)
  if (configured !== undefined) {
    if (executable(configured)) return configured
    const where = lookup.configured !== undefined ? `the configured ${lookup.name}` : lookup.variable
    throw new ToolLookupError(`${where} is ${configured}, which is not an executable file: point it at ${lookup.name} or unset it`)
  }
  const shell = await loginShell(lookup.name, env, lookup.shellTimeout)
  if (shell) return shell
  return locations(lookup.folders, lookup.file ?? lookup.name).find(executable) ?? null
}

/** The paths of `file` in `folders`, without repeats, in order. */
export function locations(folders: readonly string[], file: string): string[] {
  return [...new Set(folders)].map((folder) => join(folder, file))
}
