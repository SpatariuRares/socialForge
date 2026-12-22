/**
 * Runs ffmpeg and ffprobe, the only place that does. The binary comes from FORGE_FFMPEG or
 * FORGE_FFPROBE when set, else from PATH; bundling them in the app waits for the license choice.
 */

import { execFile, spawnSync } from 'node:child_process'

export type Tool = 'ffmpeg' | 'ffprobe'

export interface Done {
  stdout: Buffer
  stderr: Buffer
}

/** Runs [tool, ...args]; resolves with its output, rejects with a one-line MediaError. */
export type Runner = (args: [Tool, ...string[]]) => Promise<Done>
/** The same, waiting for it: for the probes of a check that composes a post (the models are
 * synchronous), never for an encode. */
export type SyncRunner = (args: [Tool, ...string[]]) => Done

/** The message when a binary is missing, the same one ReelForge gave. */
export const MISSING = (tool: Tool): string => `${tool} not found: install FFmpeg (ffmpeg and ffprobe) and put it on PATH`

/** A media step that cannot go on, in one line; `failed` when the binary ran and failed. */
export class MediaError extends Error {
  readonly failed: boolean
  constructor(message: string, failed = false) {
    super(message)
    this.failed = failed
    this.name = 'MediaError'
  }
}

// The grey frames of a long reel: 10 a second of 108×192 bytes, about 12 MB a minute.
const MAX_BUFFER = 1024 * 1024 * 1024

/** The binary of `tool`: FORGE_FFMPEG / FORGE_FFPROBE, else its name on PATH. */
export function binary(tool: Tool, env: NodeJS.ProcessEnv = process.env): string {
  const set = env[tool === 'ffmpeg' ? 'FORGE_FFMPEG' : 'FORGE_FFPROBE']
  return set && set.trim() ? set : tool
}

export const run: Runner = ([tool, ...args]) =>
  new Promise((resolve, reject) => {
    execFile(binary(tool), args, { encoding: 'buffer', maxBuffer: MAX_BUFFER }, (error, stdout, stderr) => {
      if (!error) return resolve({ stdout, stderr })
      reject(failure(tool, args, error, stderr))
    })
  })

export const runSync: SyncRunner = ([tool, ...args]) => {
  const done = spawnSync(binary(tool), args, { maxBuffer: MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'] })
  const stderr = done.stderr ?? Buffer.alloc(0)
  if (done.error) throw failure(tool, args, done.error, stderr)
  if (done.status !== 0) throw failure(tool, args, new Error(`exit ${done.status}`), stderr)
  return { stdout: done.stdout, stderr }
}

/** The one-line MediaError of a run that did not start or failed. */
function failure(tool: Tool, args: readonly string[], error: Error, stderr: Buffer): MediaError {
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new MediaError(MISSING(tool))
  // The file the command reads: after -i for ffmpeg, the last argument for ffprobe.
  const input = args.indexOf('-i')
  const file = (input >= 0 ? args[input + 1] : args[args.length - 1]) ?? tool
  const last = stderr.toString().trim().split('\n').pop()?.trim()
  return new MediaError(`${file}: ${tool} failed${last ? ` (${last})` : ''}`, true)
}
