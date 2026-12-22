// The forge-media command line, on the memory probe.
import { describe, expect, it } from 'vitest'
import { main, USAGE } from '../../src/media/cli.ts'
import { report as loudnessReport } from '../../src/media/loudness.ts'
import { report as motionReport } from '../../src/media/motion.ts'
import { MemoryProbe } from '../../src/media/probe.ts'
import { MediaError, MISSING } from '../../src/media/run.ts'

async function cli(argv: string[], probe = new MemoryProbe()): Promise<{ code: number; out: string; err: string }> {
  let out = ''
  let err = ''
  const code = await main(argv, { stdout: (text) => (out += text), stderr: (text) => (err += text) }, probe)
  return { code, out, err }
}

describe('forge-media', () => {
  it('motion prints the measures of the reel', async () => {
    const probe = new MemoryProbe({ pace: { duration: 4.0, stills: [[3.0, 4.0]], beats: [0.0, 2.0], quiet: 1.5 } })
    expect(await cli(['motion', 'reel.mp4'], probe)).toEqual({ code: 0, out: motionReport(probe.pace) + '\n', err: '' })
  })

  it('loudness prints the level and the peak of the reel', async () => {
    const level = { integrated: -18.3, peak: -4.6 }
    const probe = new MemoryProbe({ levels: new Map([['reel.mp4', level]]) })
    const done = await cli(['loudness', 'reel.mp4'], probe)
    expect(done).toEqual({ code: 0, out: 'audio: -18.3 LUFS, peak -4.6 dBTP\n', err: '' })
    expect(done.out).toBe(loudnessReport(level) + '\n')
    expect(probe.measured).toEqual(['reel.mp4'])
  })

  it('--help prints the commands, from the command too', async () => {
    for (const argv of [['--help'], ['-h'], ['motion', '--help'], ['loudness', '-h']]) {
      expect(await cli(argv)).toEqual({ code: 0, out: USAGE + '\n', err: '' })
    }
  })

  it('a wrong command line prints the usage, exit 2', async () => {
    for (const argv of [[], ['livello', 'reel.mp4'], ['motion'], ['loudness', 'a.mp4', 'b.mp4'], ['report']]) {
      expect(await cli(argv)).toEqual({ code: 2, out: '', err: USAGE + '\n' })
    }
  })

  it('a media error is one line on stderr, exit 1, nothing on stdout', async () => {
    const probe = new MemoryProbe()
    probe.motion = () => Promise.reject(new MediaError(MISSING('ffprobe')))
    expect(await cli(['motion', 'reel.mp4'], probe)).toEqual({ code: 1, out: '', err: MISSING('ffprobe') + '\n' })
  })
})
