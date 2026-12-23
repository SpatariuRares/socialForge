/** Runs the program of an agent: the request on its standard input, its answer as text. */

import { spawn, type ChildProcess } from 'node:child_process'

/** More than any answer: a program that never stops printing must not fill the memory. */
const MOST_OUTPUT = 4_000_000

export interface Ran {
  /** Null when the program was killed. */
  code: number | null
  stdout: string
  stderr: string
  late: boolean
}

export interface RunOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  input: string
  /** Milliseconds before the program is killed with everything it started. */
  timeout: number
  /** Kills the program as soon as its standard error matches. */
  stopOn?: RegExp | undefined
}

/** The program leads a process group of its own, so what it started goes with it. */
function killTree(child: ChildProcess): void {
  if (child.pid === undefined) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).on('error', () => child.kill())
    return
  }
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    // Nothing of the group is left.
  }
}

/** Rejects only with the error of the spawn (ENOENT for a missing program). */
export function run(command: string[], options: RunOptions): Promise<Ran> {
  return new Promise((done, failed) => {
    const child = spawn(command[0]!, command.slice(1), {
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    })
    const out: Buffer[] = []
    const err: Buffer[] = []
    let size = 0
    let late = false
    const stop = () => killTree(child)
    const text = (chunks: Buffer[]) => Buffer.concat(chunks).toString('utf8')
    const collect = (chunks: Buffer[]) => (chunk: Buffer) => {
      size += chunk.length
      if (size > MOST_OUTPUT) return stop()
      chunks.push(chunk)
      if (chunks === err && options.stopOn?.test(text(err))) stop()
    }
    const timer = setTimeout(() => {
      late = true
      stop()
    }, options.timeout)
    // A group of its own does not get the terminal's Ctrl+C: it must not outlive the prompter.
    process.once('exit', stop)
    const settle = () => {
      clearTimeout(timer)
      process.off('exit', stop)
    }
    child.stdout.on('data', collect(out))
    child.stderr.on('data', collect(err))
    // A program that ends without reading the request closes the pipe: its exit tells why.
    child.stdin.on('error', () => {})
    child.stdin.end(options.input)
    child.on('error', (error) => {
      settle()
      failed(error)
    })
    // Anything it left running would hold its output open.
    if (process.platform !== 'win32') child.on('exit', stop)
    child.on('close', (code) => {
      settle()
      done({ code, stdout: text(out), stderr: text(err), late })
    })
  })
}
