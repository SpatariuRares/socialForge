/**
 * Where `codex` and `agy` are: the CLIs the Codex and agy Image Providers run, logged in with the
 * user's subscription. They are never bundled. A command launched from a desktop app does not get
 * the PATH of the user's shell, so each is looked up in this order:
 *
 * 1. the configured path: the `codex` or `agy` option of `ToolLookup` (`systemTools({ codex })`),
 *    else the environment variable `FORGE_CODEX` or `FORGE_AGY`; a configured path that is not an
 *    executable file stops, it is never passed over;
 * 2. the PATH of a login shell: `$SHELL -lc 'command -v <name>'` (`/bin/sh` without SHELL);
 * 3. the known locations: /opt/homebrew/bin, /usr/local/bin, ~/.local/bin, and for codex, an npm
 *    package, the npm global folder (`$NPM_CONFIG_PREFIX/bin`, ~/.npm-global/bin) and bun's
 *    (`$BUN_INSTALL/bin`, ~/.bun/bin).
 *
 * Missing everywhere, the Provider stops with its one line (images.ts).
 */

import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { MediaGenError } from './errors.ts'

export type Tool = 'codex' | 'agy'

/** The variable of the configured path of each tool. */
export const CONFIGURED: Record<Tool, string> = { codex: 'FORGE_CODEX', agy: 'FORGE_AGY' }

/** Finds a tool: its absolute path, or null when it is nowhere. */
export type ToolLookup = (tool: Tool) => Promise<string | null>

export interface ToolOptions {
  /** The configured paths, over FORGE_CODEX and FORGE_AGY. */
  codex?: string
  agy?: string
  env?: NodeJS.ProcessEnv
  home?: string
  /** How long the login shell may take, in milliseconds. */
  shellTimeout?: number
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

/** The known locations of `tool`, in order. */
export function knownLocations(tool: Tool, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string[] {
  const folders = ['/opt/homebrew/bin', '/usr/local/bin', join(home, '.local', 'bin')]
  if (tool === 'codex') {
    if (env.NPM_CONFIG_PREFIX?.trim()) folders.push(join(env.NPM_CONFIG_PREFIX.trim(), 'bin'))
    folders.push(join(home, '.npm-global', 'bin'))
    if (env.BUN_INSTALL?.trim()) folders.push(join(env.BUN_INSTALL.trim(), 'bin'))
    folders.push(join(home, '.bun', 'bin'))
  }
  return [...new Set(folders)].map((folder) => join(folder, tool))
}

/** The path a login shell finds for `tool`: `$SHELL -lc 'command -v <tool>'`; null when it finds
 * none, fails or takes longer than `timeout`. */
export function loginShell(tool: Tool, env: NodeJS.ProcessEnv = process.env, timeout = 10_000): Promise<string | null> {
  const shell = env.SHELL?.trim() || '/bin/sh'
  return new Promise((done) => {
    let out = ''
    let child
    try {
      child = spawn(shell, ['-lc', `command -v ${tool}`], { stdio: ['ignore', 'pipe', 'ignore'], env, timeout })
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

/** The lookup of the system, in the order above. */
export function systemTools(options: ToolOptions = {}): ToolLookup {
  const env = options.env ?? process.env
  return async (tool) => {
    const variable = CONFIGURED[tool]
    const configured = options[tool] ?? (env[variable]?.trim() || undefined)
    if (configured !== undefined) {
      if (executable(configured)) return configured
      const where = options[tool] !== undefined ? `the configured ${tool}` : variable
      throw new MediaGenError(`${where} is ${configured}, which is not an executable file: point it at ${tool} or unset it`)
    }
    const shell = await loginShell(tool, env, options.shellTimeout)
    if (shell) return shell
    return knownLocations(tool, env, options.home).find(executable) ?? null
  }
}

/** A lookup with fixed answers, for tests: the path of each tool, or null. */
export function fixedTools(found: Partial<Record<Tool, string | null>>): ToolLookup {
  return async (tool) => found[tool] ?? null
}
