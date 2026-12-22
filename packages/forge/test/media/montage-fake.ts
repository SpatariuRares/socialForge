// ffprobe and ffmpeg for the montage tests of media and of the command line (ReelForge's
// tests/test_montage_media.py FakeRun): no real tool runs.
import { existsSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname } from 'node:path'
import * as montage from '../../src/media/montage.ts'
import type { Done, Runner, SyncRunner } from '../../src/media/run.ts'
import { py } from '../../src/project/index.ts'

// A silencedetect log: silence from 2.0 to 3.0 s and from 7.5 s to the end of a 10 s clip.
export const SILENCE_LOG = `[silencedetect @ 0x1] silence_start: 2
[silencedetect @ 0x1] silence_end: 3 | silence_duration: 1
[silencedetect @ 0x1] silence_start: 7.5
`

/** ffprobe and ffmpeg for tests: the duration, colour transfer and audio of each clip are set in
 * advance; an ffmpeg encode writes its outputs (every path argument not there yet) so the files
 * exist after it, and every call is kept. `sync` and `async` answer the same. */
export class FakeRun {
  seconds = 10.0
  transfer = 'bt709'
  audio = true
  /** The clips without video, by name. */
  silent = new Set<string>()
  readonly calls: string[][] = []

  readonly sync: SyncRunner = (args) => this.answer(args)
  readonly async: Runner = async (args) => this.answer(args)
  readonly clips: montage.ClipProbe = montage.ffprobeClips(this.sync)

  answer(given: readonly string[]): Done {
    const args = [...given]
    this.calls.push(args)
    let out = ''
    let err = ''
    const joined = args.join(' ')
    if (args[0] === 'ffprobe' && joined.includes('format=duration')) out = `${py.repr(this.seconds)}\n`
    else if (args[0] === 'ffprobe' && joined.includes('stream=color_transfer')) out = `${this.transfer}\n`
    else if (args[0] === 'ffprobe' && args.includes('-select_streams') && args.includes('a')) out = this.audio ? '1\n' : ''
    else if (args[0] === 'ffprobe' && args.includes('-select_streams') && args.includes('v')) out = this.silent.has(basename(args[args.length - 1]!)) ? '' : '0\n'
    else if (args[0] === 'ffmpeg' && args.includes('-filters')) out = ' .. tonemap V->V\n'
    else if (args[0] === 'ffmpeg' && joined.includes('silencedetect')) err = SILENCE_LOG
    else if (args[0] === 'ffmpeg') {
      for (const arg of args.slice(1)) {
        if (['.mp4', '.wav', '.mkv', '.txt'].includes(extname(arg)) && !existsSync(arg) && existsSync(dirname(arg))) writeFileSync(arg, 'media')
      }
    }
    return { stdout: Buffer.from(out), stderr: Buffer.from(err) }
  }

  encodes(): string[][] {
    return this.calls.filter((call) => call[0] === 'ffmpeg' && !call.includes('-filters'))
  }

  media(): montage.Media {
    return { runner: this.async, clips: this.clips }
  }
}
