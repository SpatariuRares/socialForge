/**
 * The check commands a project declares (`[checks]` of reelforge.toml, ReelForge's checks.py),
 * run from the project root and without a shell: `commands` by `check` after the engine rules
 * pass, with the post identifier appended; `after_render` by the render once the media are
 * written, with the rendered folder of the post appended (the render is not here: `afterRender`
 * is for it).
 */

import { spawnSync } from 'node:child_process'
import { constants } from 'node:os'
import { py } from '@social-forge/project'
import { general } from '@social-forge/pyformat'

/** Seconds before one check counts as stuck, and the budget of all of them, so that hanging
 * commands never trip the 60 seconds of the hook. */
export const TIMEOUT = 30
export const TOTAL_TIMEOUT = 45
/** The same for the checks after the render, which may open a browser. */
export const AFTER_RENDER_TIMEOUT = 120
export const AFTER_RENDER_TOTAL_TIMEOUT = 300
/** What the messages call each kind of check. */
export const PROJECT = 'project checks'
export const AFTER_RENDER = 'checks after the render'
/** The exit code when no rule or check failed but some check could not run. */
export const UNAVAILABLE = 3

/** What the declared checks gave: the failures and the checks that could not run. */
export interface Report {
  failures: string[]
  unavailable: string[]
  kind: string
}

/** The message when a check failed (with those that could not run). */
export function failureMessage(report: Report, postId: string): string {
  return [`${postId}: ${report.kind} failed:`, ...report.failures, ...report.unavailable].join('\n')
}

/** The message when no check failed but some could not run. */
export function unavailableMessage(report: Report, postId: string): string {
  return [`${postId}: ${report.kind} could not run:`, ...report.unavailable].join('\n')
}

/** What a finished command said and how it ended. */
export interface Done {
  stdout: string
  stderr: string
  status: number
}

/** The non-empty stderr and stdout of `done`, stripped and joined by a newline. */
export function outputOf(done: Pick<Done, 'stdout' | 'stderr'>): string {
  return [done.stderr, done.stdout].map((part) => py.strip(part)).filter(Boolean).join('\n')
}

/** How a command is run: what it printed and its exit code; throws `{code}` (an OSError) when it
 * cannot start and `Timeout` when it does not finish within `seconds`. */
export type Spawn = (command: readonly string[], cwd: string, seconds: number) => Done

export class Timeout extends Error {}

/** subprocess.run(command, cwd=cwd, capture_output=True, encoding="utf-8", errors="replace",
 * timeout=seconds) */
export const spawn: Spawn = (command, cwd, seconds) => {
  const done = spawnSync(command[0]!, command.slice(1), { cwd, timeout: seconds * 1000, maxBuffer: 1 << 30 })
  const error = done.error as NodeJS.ErrnoException | undefined
  if (error?.code === 'ETIMEDOUT') throw new Timeout()
  if (error) throw error
  // Text mode: invalid UTF-8 replaced, universal newlines.
  const decode = (data: Buffer | null): string => new TextDecoder('utf-8').decode(data ?? Buffer.alloc(0)).replace(/\r\n?/g, '\n')
  // A command killed by a signal ends with minus its number, as Python's returncode.
  const status = done.status ?? -(done.signal ? constants.signals[done.signal] : 0)
  return { stdout: decode(done.stdout), stderr: decode(done.stderr), status }
}

/** Runs every command of `commands` in order from `root` with `postId` appended, the failures
 * (a non-zero exit) apart from the commands that could not start or finish. */
export function run(commands: readonly (readonly string[])[], postId: string, root: string, runner: Spawn = spawn): Report {
  return runAll(commands, postId, root, Math.min(TIMEOUT, TOTAL_TIMEOUT / Math.max(commands.length, 1)), PROJECT, runner)
}

/** Runs every `after_render` command from `root` with the rendered `folder` of the post
 * appended, as `run` does. */
export function afterRender(commands: readonly (readonly string[])[], folder: string, root: string, runner: Spawn = spawn): Report {
  const limit = Math.min(AFTER_RENDER_TIMEOUT, AFTER_RENDER_TOTAL_TIMEOUT / Math.max(commands.length, 1))
  return runAll(commands, folder, root, limit, AFTER_RENDER, runner)
}

function runAll(commands: readonly (readonly string[])[], postId: string, root: string, limit: number, kind: string, runner: Spawn): Report {
  const report: Report = { failures: [], unavailable: [], kind }
  for (const command of commands) {
    const shown = [...command, postId].join(' ')
    let done: Done
    try {
      done = runner([...command, postId], root, limit)
    } catch (error) {
      if (error instanceof Timeout) {
        report.unavailable.push(`check did not finish in ${general(limit)} s (${shown})`)
        continue
      }
      if (py.isOsError(error)) {
        report.unavailable.push(`check could not start (${shown}): ${py.oserror(error, command[0]!)}`)
        continue
      }
      throw error
    }
    if (done.status !== 0) {
      const said = outputOf(done) || `exit ${done.status}, without a message`
      report.failures.push(`${shown}:\n${said}`)
    }
  }
  return report
}
