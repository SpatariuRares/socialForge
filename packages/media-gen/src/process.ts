/**
 * Runs the CLIs of the Image Providers (codex, agy) and ImageMagick, as ReelForge's subprocess
 * calls did: stdin closed (with stdin open `codex exec` and agy wait for input), the output
 * captured as text, a timeout that kills the process.
 */

import { spawn } from 'node:child_process'

export interface Ran {
  /** The exit code; null when the process was killed. */
  code: number | null
  stdout: string
  stderr: string
  /** Whether it was killed past `timeout`. */
  late: boolean
}

export interface RunOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  /** Seconds before the process is killed. */
  timeout: number
  /** Each line of stderr as it comes; return true to kill the process at once. */
  watch?: (line: string) => boolean
}

/** Runs `file` with `args`; rejects with the spawn error (ENOENT for a missing file). */
export function capture(file: string, args: string[], options: RunOptions): Promise<Ran> {
  return new Promise((done, failed) => {
    const child = spawn(file, args, { cwd: options.cwd, env: options.env, stdio: ['ignore', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    const err: Buffer[] = []
    let late = false
    let pending = ''
    const timer = setTimeout(() => {
      late = true
      child.kill('SIGKILL')
    }, options.timeout * 1000)
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => {
      err.push(chunk)
      if (!options.watch) return
      pending += chunk.toString('utf8')
      const lines = pending.split('\n')
      pending = lines.pop()!
      for (const line of lines) if (options.watch(line + '\n')) child.kill('SIGKILL')
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      failed(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (options.watch && pending && options.watch(pending)) {
        // The last line, without its newline: nothing left to stop.
      }
      done({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), late })
    })
  })
}

/** Runs a command with the terminal's stdout and stderr (ImageMagick); resolves with its exit
 * code, rejects with the spawn error. */
export type Exec = (command: string[], cwd: string, env: NodeJS.ProcessEnv) => Promise<number | null>

export const exec: Exec = (command, cwd, env) =>
  new Promise((done, failed) => {
    const child = spawn(command[0]!, command.slice(1), { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] })
    child.on('error', failed)
    child.on('close', (code) => done(code))
  })
