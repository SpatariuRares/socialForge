/**
 * What the Providers and the commands reach outside the process, gathered in one place so a test
 * replaces every piece of it: the keys (credential store and environment), the `fetch` of the
 * HTTP Providers, the lookup of codex and agy, ffmpeg, the clock, where lines are printed.
 */

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run as ffmpegRun, type Runner } from '@social-forge/media'
import { systemKeys, type Keys } from './credentials.ts'
import { globalFetch, type Fetch } from './http.ts'
import { exec, type Exec } from './process.ts'
import { systemTools, type ToolLookup } from './tools.ts'

/** The waits of the Providers, in seconds (ReelForge's TIMEOUT, AGY_HEADROOM and the others). */
export interface Timeouts {
  /** One image: past ten minutes the Image Provider is stuck. */
  image: number
  /** How much longer than its own --print-timeout agy is waited for. */
  agyHeadroom: number
  /** `codex login status`. */
  login: number
  /** One block of speech. */
  speech: number
  /** One transcription. */
  transcription: number
}

export const TIMEOUTS: Timeouts = { image: 600, agyHeadroom: 60, login: 30, speech: 180, transcription: 900 }

export interface Context {
  /** The environment of the commands run (codex, agy, magick), and of the lookups. */
  env: NodeJS.ProcessEnv
  keys: Keys
  fetch: Fetch
  tools: ToolLookup
  /** ffmpeg and ffprobe (packages/media). */
  ffmpeg: Runner
  /** ImageMagick, with the terminal's output. */
  exec: Exec
  timeouts: Timeouts
  sleep: (seconds: number) => Promise<void>
  /** A line printed on stdout while a command runs (a retry, a take heard). */
  print: (line: string) => void
  /** A new empty temporary folder. */
  temporary: () => string
}

/** The context of the command line: the system's. */
export function systemContext(print: (line: string) => void = (line) => process.stdout.write(line + '\n'), env: NodeJS.ProcessEnv = process.env): Context {
  return {
    env,
    keys: systemKeys(env),
    fetch: globalFetch,
    tools: systemTools({ env }),
    ffmpeg: ffmpegRun,
    exec,
    timeouts: TIMEOUTS,
    sleep: (seconds) => new Promise((done) => setTimeout(done, seconds * 1000)),
    print,
    temporary: () => mkdtempSync(join(tmpdir(), 'tmp')),
  }
}
