/**
 * The check hook of the Claude Code plugin (ReelForge's hook.py, `reelforge hook-check`): after a
 * Write or Edit of a post's copy.json or facts.json, `check` on that post, so whoever wrote the
 * text reads the broken rules right away.
 *
 * It reads the PostToolUse payload on stdin (`tool_input.file_path` and `cwd`), looks for
 * reelforge.toml walking up from the edited file and then from the session folder, and checks
 * only a post folder inside the declared content or examples: `<folder>/<post>/` or
 * `<folder>/<state>/<post>/`. The exit code is the hook's: 0 and silent when there is nothing to
 * check or the rules hold, 2 with the reasons on stderr when rules or project checks fail, 0 with
 * a warning on stderr when project checks could not run. The check runs as its own process
 * (`forge-content check <post>`), within 60 seconds.
 */

import { fileURLToPath } from 'node:url'
import { config as configs, ConfigError, py, pyjson, pypath, type Config } from '@social-forge/project'
import * as checks from './checks.ts'

/** The files of a post that `check` reads. */
export const FILES = ['copy.json', 'facts.json']
/** Seconds before a check counts as stuck: the hook must not hold the session. */
export const TIMEOUT = 60
/** The lines of the output of `check` returned to the writer. */
export const LINES = 20
/** The exit codes of a Claude Code hook: 2 shows stderr to the model. */
export const SILENT = 0
export const BLOCKING = 2

/** The command that runs `check` (this package's bin, with the Node of this process). */
export function checkCommand(): string[] {
  const here = import.meta.url
  const bin = fileURLToPath(new URL(here.endsWith('.ts') ? './bin.ts' : './bin.js', here))
  return [process.execPath, bin]
}

/** The configuration of the project of `file` or, if none, of the session folder `cwd`; null if
 * neither is in a project. A reelforge.toml that exists but is broken throws ConfigError. */
export function projectOf(file: string, cwd: string | null): Config | null {
  for (const start of [pypath.parent(file), cwd]) {
    if (start === null) continue
    const where = pypath.resolve(start, process.cwd())
    try {
      configs.find(where)
    } catch (error) {
      if (error instanceof ConfigError) continue
      throw error
    }
    return configs.load(where)
  }
  return null
}

/** The post of `file` and whether it is an example, if `file` is a copy.json or facts.json in a
 * post folder of the declared content or examples; else null. */
export function postOf(file: string, config: Config): [string, boolean] | null {
  if (!FILES.includes(pypath.name(file))) return null
  const folder = pypath.parent(pypath.resolve(file, process.cwd()))
  const states = configs.states(config)
  for (const [base, example] of [[config.examples, true], [config.content, false]] as const) {
    const inner = pypath.relativeTo(folder, pypath.resolve(base, process.cwd()))
    if (inner === null) continue
    const parts = pypath.parts(inner)
    if (parts.length === 1 && !states.includes(parts[0]!)) return [parts[0]!, example]
    if (parts.length === 2 && states.includes(parts[0]!)) return [parts[1]!, example]
  }
  return null
}

export interface HookOptions {
  /** The command that runs `check` (checkCommand() without). */
  command?: readonly string[]
  /** The folder of the session when the payload has none (CLAUDE_PROJECT_DIR). */
  projectDir?: string
  spawn?: checks.Spawn
}

/** The hook on the PostToolUse `payload`: the exit code, with the reasons on `stderr`. */
export function run(payload: string, stderr: (text: string) => void, options: HookOptions = {}): number {
  let data: py.Py
  try {
    data = pyjson.loads(payload)
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) return SILENT
    throw error
  }
  const toolInput = py.isDict(data) ? data.get('tool_input') : undefined
  const path = py.isDict(toolInput) ? toolInput.get('file_path') : undefined
  if (typeof path !== 'string' || !path) return SILENT
  const given = py.isDict(data) ? data.get('cwd') : undefined
  const session = py.truthy(given) ? given : (options.projectDir ?? process.env.CLAUDE_PROJECT_DIR)
  const cwd = typeof session === 'string' && session ? session : null
  const file = pypath.isAbsolute(path) || cwd === null ? pypath.normal(path) : pypath.join(cwd, path)
  // Facts come first, then the texts: without copy.json there is nothing to check yet.
  if (!FILES.includes(pypath.name(file)) || !pypath.isFile(pypath.join(pypath.parent(file), 'copy.json'))) return SILENT
  let config: Config | null
  try {
    config = projectOf(file, cwd)
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error
    stderr(`instagram-reel-forge: ${error.message}\n`)
    return BLOCKING
  }
  const found = config === null ? null : postOf(file, config)
  if (found === null) return SILENT
  const [post, example] = found
  const command = [...(options.command ?? checkCommand()), 'check', post, ...(example ? ['--example'] : [])]
  const shown = ['forge-content', 'check', post, ...(example ? ['--example'] : [])].join(' ')
  let done: checks.Done
  try {
    done = (options.spawn ?? checks.spawn)(command, config!.root, TIMEOUT)
  } catch (error) {
    if (error instanceof checks.Timeout) {
      stderr(`${post}: \`${shown}\` did not finish in ${TIMEOUT} seconds\n`)
      return BLOCKING
    }
    throw error
  }
  if (done.status === 0) return SILENT
  const unavailable = done.status === checks.UNAVAILABLE
  const header = unavailable ? `${post}: extra checks did not run (\`${shown}\`):` : `${post}: ${file} breaks the content rules (\`${shown}\`):`
  stderr(header + '\n')
  const output = py.splitlines(checks.outputOf(done)).slice(-LINES)
  if (output.length) stderr(output.join('\n') + '\n')
  return unavailable ? SILENT : BLOCKING
}
