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
 * Missing everywhere, the Provider stops with its one line (images.ts). The lookup itself is
 * packages/tool-lookup's.
 */

import { homedir } from 'node:os'
import { join } from 'node:path'
import { executable, find, loginShell as shellLookup, ToolLookupError } from '@social-forge/tool-lookup'
import { MediaGenError } from './errors.ts'

// The lookup is packages/tool-lookup's, shared with packages/repository (git).
export { executable }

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

/** The known folders of `tool`, in order. */
function knownFolders(tool: Tool, env: NodeJS.ProcessEnv, home: string): string[] {
  const folders = ['/opt/homebrew/bin', '/usr/local/bin', join(home, '.local', 'bin')]
  if (tool === 'codex') {
    if (env.NPM_CONFIG_PREFIX?.trim()) folders.push(join(env.NPM_CONFIG_PREFIX.trim(), 'bin'))
    folders.push(join(home, '.npm-global', 'bin'))
    if (env.BUN_INSTALL?.trim()) folders.push(join(env.BUN_INSTALL.trim(), 'bin'))
    folders.push(join(home, '.bun', 'bin'))
  }
  return folders
}

/** The known locations of `tool`, in order. */
export function knownLocations(tool: Tool, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string[] {
  return [...new Set(knownFolders(tool, env, home))].map((folder) => join(folder, tool))
}

/** The path a login shell finds for `tool`: `$SHELL -lc 'command -v <tool>'`; null when it finds
 * none, fails or takes longer than `timeout`. */
export function loginShell(tool: Tool, env: NodeJS.ProcessEnv = process.env, timeout = 10_000): Promise<string | null> {
  return shellLookup(tool, env, timeout)
}

/** The lookup of the system, in the order above. */
export function systemTools(options: ToolOptions = {}): ToolLookup {
  const env = options.env ?? process.env
  return async (tool) => {
    try {
      return await find({
        name: tool,
        variable: CONFIGURED[tool],
        configured: options[tool],
        folders: knownFolders(tool, env, options.home ?? homedir()),
        env,
        ...(options.shellTimeout !== undefined ? { shellTimeout: options.shellTimeout } : {}),
      })
    } catch (error) {
      if (error instanceof ToolLookupError) throw new MediaGenError(error.message)
      throw error
    }
  }
}

/** A lookup with fixed answers, for tests: the path of each tool, or null. */
export function fixedTools(found: Partial<Record<Tool, string | null>>): ToolLookup {
  return async (tool) => found[tool] ?? null
}
