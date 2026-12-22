// The footage of a montage reel (ReelForge's tests/test_montage_media.py): the cuts of cuts.json,
// their problems, the assembly of footage.mp4 and voice.wav, the speech ranges of a clip, the
// backdrop of a voice over without video and the loudness target of the correction. The unit
// tests answer ffprobe and ffmpeg with a fake runner; the last ones run the real ffmpeg on tiny
// synthetic clips, skipped without it.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Loudness } from '../../src/media/loudness.ts'
import * as loudness from '../../src/media/loudness.ts'
import * as montage from '../../src/media/montage.ts'
import { cut, MontageError } from '../../src/media/montage.ts'
import { duration, FFmpeg, MemoryProbe, videoSize } from '../../src/media/probe.ts'
import type { Runner } from '../../src/media/run.ts'
import { FakeRun } from './montage-fake.ts'
import { py } from '../../src/project/index.ts'

let root: string
let footage: string
let post: string
let renders: string
let copy: py.PyDict
let fake: FakeRun

const writeCuts = (cuts: unknown): void => writeFileSync(join(post, 'cuts.json'), typeof cuts === 'string' ? cuts : JSON.stringify(cuts))
const assemble = (given: py.PyDict = copy): Promise<montage.Assembly> => montage.assemble(root, post, renders, given, fake.media())
const withCopy = (fields: Record<string, py.Py>): py.PyDict => new Map([...copy, ...Object.entries(fields)])

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'montage-media-')))
  footage = join(root, 'media', 'reel')
  mkdirSync(footage, { recursive: true })
  for (const name of ['take1.mov', 'take2.mov']) writeFileSync(join(footage, name), 'clip')
  post = join(root, 'content', 'drafts', 'reel')
  mkdirSync(post, { recursive: true })
  renders = join(root, 'out')
  copy = new Map<string, py.Py>([
    ['format', 'montage'],
    ['footage', 'media/reel'],
  ])
  fake = new FakeRun()
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('loadCuts', () => {
  it('gives the cuts in order with their defaults', () => {
    writeCuts([
      { clip: 'take1.mov', in: 0.5, out: 2 },
      { clip: 'take2.mov', in: 1, out: 3.25, zoom: 1.2, focus: [0.4, 0.3] },
    ])
    expect(montage.loadCuts(post)).toEqual([cut('take1.mov', 0.5, 2.0, 1.0, [0.5, 0.5]), cut('take2.mov', 1.0, 3.25, 1.2, [0.4, 0.3])])
  })

  it('stops on a missing cuts.json, naming it', () => {
    expect(() => montage.loadCuts(post)).toThrow(/cuts\.json is missing/)
  })

  it('stops on a malformed cuts.json, naming the cut', () => {
    for (const [cuts, message] of [
      ['not json', /cuts\.json: not JSON/],
      [{ clip: 'take1.mov' }, /cuts\.json: a list of cuts/],
      [[{ clip: 'take1.mov', in: 0 }], /cut 1: .*`out`/],
      [[{ clip: 'take1.mov', in: 0, out: 1 }, { in: 0, out: 1 }], /cut 2: .*`clip`/],
      [[{ clip: 'take1.mov', in: 0, out: 1, zoom: 'big' }], /cut 1: .*`zoom`/],
      [[{ clip: 'take1.mov', in: 0, out: 1, focus: [0.5] }], /cut 1: .*`focus`/],
    ] as const) {
      writeCuts(cuts)
      expect(() => montage.loadCuts(post), JSON.stringify(cuts)).toThrow(message)
      expect(() => montage.loadCuts(post)).toThrow(MontageError)
    }
  })
})

describe('cutProblems', () => {
  it('finds none in good cuts', () => {
    const cuts = [cut('take1.mov', 0, 2), cut('take2.mov', 1, 10, 1.3, [0, 1])]
    expect(montage.cutProblems(root, copy, cuts, fake.clips)).toEqual([])
  })

  it('names the cut and its clip in each problem', () => {
    const cuts = [cut('take3.mov', 0, 1), cut('take1.mov', 2, 2), cut('take1.mov', 9, 10.5), cut('take2.mov', 0, 1, 0.8), cut('take2.mov', 0, 1, 1.0, [1.2, -0.1])]
    const problems = montage.cutProblems(root, copy, cuts, fake.clips)
    expect(problems).toEqual([
      'cut 1 (take3.mov): take3.mov is not in media/reel',
      'cut 2 (take1.mov): in 2.0 is not before out 2.0',
      'cut 3 (take1.mov): out 10.5 is past the end of the clip (10.00 s)',
      'cut 4 (take2.mov): zoom 0.8 is under 1, a punch-in only goes closer',
      'cut 5 (take2.mov): focus [1.2, -0.1] is outside 0-1',
    ])
  })

  it('has one problem without the footage folder', () => {
    const cuts = [cut('take1.mov', 0, 1)]
    expect(montage.cutProblems(root, new Map([['format', 'montage']]), cuts, fake.clips)[0]).toMatch(/`footage`/)
    const problems = montage.cutProblems(root, new Map([['footage', 'media/none']]), cuts, fake.clips)
    expect(problems).toEqual([`the footage folder media/none is missing in ${root}`])
  })

  it('reads each clip once', () => {
    montage.cutProblems(root, copy, [cut('take1.mov', 0, 1), cut('take1.mov', 2, 3)], fake.clips)
    expect(fake.calls.filter((call) => call.join(' ').includes('format=duration'))).toHaveLength(1)
  })
})

describe('assemble', () => {
  beforeEach(() =>
    writeCuts([
      { clip: 'take1.mov', in: 0, out: 2 },
      { clip: 'take2.mov', in: 1, out: 2.5, zoom: 1.25, focus: [0.3, 0.4] },
    ]),
  )

  it('writes the footage and the voice', async () => {
    const done = await assemble()
    expect(done.footage).toBe(join(renders, 'reel', 'montage', 'footage.mp4'))
    expect(done.voice).toBe(join(post, 'voices', 'voice.wav'))
    expect(existsSync(done.footage)).toBe(true)
    expect(existsSync(done.voice)).toBe(true)
    expect(done.seconds).toBeCloseTo(3.5)
    const encodes = fake.encodes().map((call) => call.join(' ')).join(' ')
    for (const expected of ['scale=1080:1920', 'fps=30', 'libx264', 'yuv420p', 'afade=t=in:d=0.012', 'highpass=f=80', 'afftdn', 'acompressor', 'aac', 'pcm_s16le', '/1.25', '0.3*iw', '0.4*ih']) {
      expect(encodes).toContain(expected)
    }
    expect(encodes).not.toContain('tonemap')
    expect(existsSync(join(renders, 'reel', 'montage', 'work'))).toBe(false)
  })

  it('cuts each segment frame-exact, as ReelForge writes the command', async () => {
    await assemble()
    const [first] = fake.encodes()
    expect(first).toEqual([
      'ffmpeg', '-v', 'error', '-y', '-ss', '0.000000', '-t', '2.100000', '-i', join(footage, 'take1.mov'),
      '-filter_complex',
      "[0:v]crop=w='trunc(min(iw,ih*9/16)/1/2)*2':h='trunc(min(ih,iw*16/9)/1/2)*2':x='clip(0.5*iw-ow/2,0,iw-ow)':y='clip(0.5*ih-oh/2,0,ih-oh)',scale=1080:1920:flags=lanczos,fps=30,setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=1,trim=end_frame=60,setpts=PTS-STARTPTS[v];" +
        '[0:a]aformat=sample_fmts=s16:sample_rates=48000:channel_layouts=mono,apad=whole_dur=2.000000,atrim=end=2.000000,asetpts=PTS-STARTPTS,afade=t=in:d=0.012,afade=t=out:st=1.988000:d=0.012[a]',
      '-map', '[v]', '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', '-pix_fmt', 'yuv420p',
      '-r', '30', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-map', '[a]', '-c:a', 'pcm_s16le', '-ar', '48000',
      join(renders, 'reel', 'montage', 'work', 'cut-001.mkv'),
    ])
  })

  it('does not encode an unchanged edit again', async () => {
    const first = await assemble()
    const before = fake.encodes().length
    const again = await assemble()
    expect(fake.encodes()).toHaveLength(before)
    expect(again).toEqual(first)
  })

  it('encodes a changed cut or clip again', async () => {
    await assemble()
    for (const change of [
      () => writeCuts([{ clip: 'take1.mov', in: 0, out: 1 }]),
      () => utimesSync(join(footage, 'take1.mov'), 1, 1),
      () => writeFileSync(join(footage, 'take1.mov'), 'longer clip'),
    ]) {
      const before = fake.encodes().length
      change()
      await assemble()
      expect(fake.encodes().length).toBeGreaterThan(before)
    }
  })

  it('encodes again for a new engine version', async () => {
    await assemble()
    const before = fake.encodes().length
    await montage.assemble(root, post, renders, copy, { ...fake.media(), engine: '99.0.0' })
    expect(fake.encodes().length).toBeGreaterThan(before)
  })

  it('tone-maps an HDR clip to SDR', async () => {
    for (const transfer of ['arib-std-b67', 'smpte2084']) {
      fake.transfer = transfer
      writeCuts([{ clip: 'take1.mov', in: 0, out: 1, zoom: 1 }])
      await assemble()
      const last = fake.encodes().at(-2)!.join(' ')
      expect(last).toContain('bt709')
      expect(last.includes('tonemap') || last.includes('colorspace'), last).toBe(true)
    }
  })

  it('gives a clip without audio its silence', async () => {
    fake.audio = false
    await assemble()
    expect(fake.encodes()[0]!.join(' ')).toContain('anullsrc')
  })

  it('stops on bad cuts before encoding', async () => {
    writeCuts([{ clip: 'take9.mov', in: 0, out: 1 }])
    await expect(assemble()).rejects.toThrow(/cut 1 \(take9\.mov\)/)
    expect(fake.encodes()).toEqual([])
  })
})

describe('silences', () => {
  it('gives the speech ranges with their pads', async () => {
    expect(await montage.silences(join(footage, 'take1.mov'), {}, fake.async)).toEqual([
      [0.0, 2.1],
      [2.93, 7.6],
    ])
    const command = fake.calls.map((call) => call.join(' ')).find((call) => call.includes('silencedetect'))!
    expect(command).toContain('silencedetect=n=-38dB:d=0.32')
  })

  it('merges short gaps', async () => {
    expect(await montage.silences(join(footage, 'take1.mov'), { padIn: 0.5, padOut: 0.45 }, fake.async)).toEqual([[0.0, 7.95]])
  })

  it('lists the clips of a footage folder by name', () => {
    writeFileSync(join(footage, 'notes.txt'), 'notes')
    writeFileSync(join(footage, 'voice.WAV'), 'audio')
    expect(montage.clips(footage).map((clip) => basename(clip))).toEqual(['take1.mov', 'take2.mov', 'voice.WAV'])
  })
})

describe('a backdrop', () => {
  beforeEach(() => {
    writeFileSync(join(footage, 'voice.wav'), 'audio')
    writeFileSync(join(footage, 'robot.mp4'), 'loop')
    fake.silent = new Set(['voice.wav'])
    writeCuts([
      { clip: 'voice.wav', in: 0, out: 2 },
      { clip: 'voice.wav', in: 3, out: 5 },
    ])
  })

  it('is needed by a clip without video', () => {
    const problems = montage.cutProblems(root, copy, montage.loadCuts(post), fake.clips)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('cut 1 (voice.wav): voice.wav has no video: add `backdrop`')
  })

  it('is named when missing', () => {
    expect(montage.cutProblems(root, withCopy({ backdrop: 'gone.mp4' }), montage.loadCuts(post), fake.clips)).toEqual(['backdrop: gone.mp4 is not in media/reel'])
  })

  it('loops along the timeline under the voice', async () => {
    await assemble(withCopy({ backdrop: 'robot.mp4' }))
    const cuts = fake.encodes().filter((call) => call.includes('-filter_complex') && !call.includes('concat'))
    expect(cuts).toHaveLength(2)
    for (const [n, call] of cuts.entries()) {
      const first = call.indexOf('-i')
      expect(call[first + 1]).toBe(join(footage, 'robot.mp4'))
      expect(call.slice(0, first)).toContain('-stream_loop')
      expect(call[call.indexOf('-ss') + 1]).toBe(['0.000000', '2.000000'][n])
      expect(call[call.indexOf('-filter_complex') + 1]).toContain('[1:a]')
    }
  })

  it('is held when it is a still', async () => {
    writeFileSync(join(footage, 'robot.png'), 'png')
    await assemble(withCopy({ backdrop: 'robot.png' }))
    const call = fake.encodes().find((found) => found.includes('-filter_complex'))!
    expect(call[call.indexOf('-loop') + 1]).toBe('1')
    expect(call).not.toContain('-stream_loop')
  })
})

describe('the loudness target', () => {
  it('sets the gain towards it', () => {
    expect(loudness.gain({ integrated: -18.3, peak: -4.6 }, -14.0)).toBe(4.3)
    expect(loudness.gain({ integrated: -18.3, peak: -4.6 })).toBe(loudness.gain({ integrated: -18.3, peak: -4.6 }, loudness.TARGET))
    expect(loudness.problems({ integrated: -15.5, peak: -2.0 }, true, -14.0)).toEqual(['audio at -15.5 LUFS, outside -14.0 ± 1.0'])
    expect(loudness.problems({ integrated: -14.2, peak: -2.0 }, true, -14.0)).toEqual([])
  })

  it('adds what the limiter eats in a second pass', async () => {
    // A lavalier voice: +19 dB to -14, the limiter takes 1 dB back, the second pass adds it.
    const folder = mkdtempSync(join(tmpdir(), 'montage-normalize-'))
    const reel = join(folder, 'reel.mp4')
    const louder = join(folder, 'reel.loudness.mp4')
    writeFileSync(reel, 'reel')
    const levels = new Map<string, Loudness>([[reel, { integrated: -33.0, peak: -14.0 }]])
    const gains: number[] = []
    const runner: Runner = async (args) => {
      if (args.includes('ebur128=peak=true')) {
        const { integrated, peak } = levels.get(args[args.indexOf('-i') + 1]!)!
        return { stdout: Buffer.alloc(0), stderr: Buffer.from(`Integrated loudness:\n    I:   ${integrated} LUFS\n  True peak:\n    Peak:   ${peak} dBFS\n`) }
      }
      const gain = Number(args[args.indexOf('-af') + 1]!.split('dB')[0]!.replace('volume=', ''))
      gains.push(gain)
      levels.set(louder, { integrated: -33.0 + gain - 1.0, peak: -3.0 })
      writeFileSync(louder, 'louder')
      return { stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) }
    }
    try {
      const after = await new FFmpeg(runner).normalize(reel, -14.0)
      expect(gains).toEqual([19.0, 20.0])
      expect(after.integrated).toBe(-14.0)
      expect(existsSync(louder)).toBe(false)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('stops after PASSES corrections', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'montage-normalize-'))
    const reel = join(folder, 'reel.mp4')
    writeFileSync(reel, 'reel')
    let passes = 0
    const runner: Runner = async (args) => {
      if (args.includes('ebur128=peak=true')) return { stdout: Buffer.alloc(0), stderr: Buffer.from('Integrated loudness:\n I: -30.0 LUFS\n True peak:\n Peak: -9.0 dBFS\n') }
      passes++
      writeFileSync(args[args.length - 1]!, 'louder')
      return { stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) }
    }
    try {
      await new FFmpeg(runner).normalize(reel)
      expect(passes).toBe(loudness.PASSES)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('is kept by the memory probe', async () => {
    const probe = new MemoryProbe()
    await probe.normalize('reel.mp4')
    await probe.normalize('reel.mp4', -14.0)
    expect(probe.targets).toEqual([loudness.TARGET, -14.0])
  })
})

function available(tool: string): boolean {
  try {
    execFileSync(tool, ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** A 320x240 test pattern at 30 fps with a 440 Hz tone, silent between `gap`. */
function clip(target: string, seconds: number, [a, b]: [number, number]): void {
  execFileSync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc=size=320x240:rate=30:duration=${seconds}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`,
    '-af', `volume=enable='between(t,${a},${b})':volume=0`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', target,
  ])
}

describe.skipIf(!available('ffmpeg') || !available('ffprobe'))('the real ffmpeg', () => {
  it('assembles two cuts with a punch-in', async () => {
    const media = join(root, 'media')
    clip(join(media, 'a.mp4'), 3, [1.0, 2.0])
    clip(join(media, 'b.mp4'), 2, [5.0, 6.0])
    writeCuts([
      { clip: 'a.mp4', in: 0.2, out: 2.7 },
      { clip: 'b.mp4', in: 0.5, out: 1.5, zoom: 1.5, focus: [0.3, 0.6] },
    ])
    const done = await montage.assemble(root, post, renders, new Map([['footage', 'media']]))
    expect(Math.abs(done.seconds - 3.5)).toBeLessThanOrEqual(0.04)
    expect(await videoSize(done.footage)).toEqual([1080, 1920])
    const rate = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate,codec_name,pix_fmt', '-of', 'csv=p=0', done.footage]).toString().trim()
    expect(rate.split(',')).toEqual(['h264', 'yuv420p', '30/1'])
    expect(Math.abs((await duration(done.footage)) - 3.5)).toBeLessThanOrEqual(0.1)
    expect(Math.abs((await duration(done.voice)) - 3.5)).toBeLessThanOrEqual(0.05)
    const speech = await montage.silences(join(media, 'a.mp4'))
    expect(speech).toHaveLength(2)
    expect(Math.abs(speech[0]![1] - 1.1)).toBeLessThanOrEqual(0.1)
    expect(Math.abs(speech[1]![0] - 1.93)).toBeLessThanOrEqual(0.1)
  }, 60_000)

  it('plays a voice over over a looped backdrop', async () => {
    const media = join(root, 'media')
    clip(join(media, 'loop.mp4'), 1, [5.0, 6.0])
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3', join(media, 'vo.wav')])
    writeCuts([{ clip: 'vo.wav', in: 0, out: 2.5 }])
    const given = new Map<string, py.Py>([['footage', 'media'], ['backdrop', 'loop.mp4']])
    expect(montage.cutProblems(root, given, montage.loadCuts(post))).toEqual([])
    const done = await montage.assemble(root, post, renders, given)
    expect(await videoSize(done.footage)).toEqual([1080, 1920])
    expect(Math.abs((await duration(done.footage)) - 2.5)).toBeLessThanOrEqual(0.1)
    expect(Math.abs((await duration(done.voice)) - 2.5)).toBeLessThanOrEqual(0.05)
  }, 60_000)
})
