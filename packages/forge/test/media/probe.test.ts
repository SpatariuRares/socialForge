// The ffprobe and ffmpeg adapter of the media probe, on a tiny video made with ffmpeg: one second
// of a moving test pattern with a tone, and the same without audio (ReelForge's
// tests/test_media_probe.py). Skipped without ffmpeg and ffprobe on PATH.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { duration, FFmpeg, jpeg, loopSeconds, videoSize } from '../../src/media/probe.ts'
import { binary, MediaError, MISSING, run, type Runner } from '../../src/media/run.ts'
import type { FormatCases } from '../../../../contracts/media/golden.ts'
import { golden } from './golden.ts'

function available(tool: string): boolean {
  try {
    execFileSync(tool, ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function make(target: string, audio: boolean): void {
  const sources = ['-f', 'lavfi', '-i', 'testsrc2=size=108x192:rate=10:duration=1']
  if (audio) sources.push('-f', 'lavfi', '-i', 'sine=frequency=440:duration=1')
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', ...sources, '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    ...(audio ? ['-c:a', 'aac'] : []), '-shortest', target,
  ])
}

describe.skipIf(!available('ffmpeg') || !available('ffprobe'))('FFmpeg', () => {
  let folder: string
  let voiced: string
  let mute: string

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'forge-media-'))
    voiced = join(folder, 'tone.mp4')
    mute = join(folder, 'mute.mp4')
    make(voiced, true)
    make(mute, false)
  })

  afterAll(() => rmSync(folder, { recursive: true, force: true }))

  it('reads the audio stream, the loudness and the motion', async () => {
    const probe = new FFmpeg()
    expect(await probe.hasAudio(voiced)).toBe(true)
    expect(await probe.hasAudio(mute)).toBe(false)
    const measured = await probe.loudness(voiced)
    expect(measured.integrated).toBeLessThan(0)
    expect(measured.peak).toBeLessThan(0)
    const pace = await probe.motion(mute)
    expect(Math.abs(pace.duration - 1.0)).toBeLessThanOrEqual(0.1)
    expect(pace.stills).toEqual([])
  })

  it('normalize brings the reel towards the social level', async () => {
    const reel = join(folder, 'reel.mp4')
    copyFileSync(voiced, reel)
    const after = await new FFmpeg().normalize(reel)
    expect(after.peak).toBeLessThanOrEqual(-1.0)
    expect(await new FFmpeg().hasAudio(reel)).toBe(true)
    expect(existsSync(join(folder, 'reel.loudness.mp4'))).toBe(false)
  })

  it('reads the length and the size of a video, and writes the JPEG of a PNG', async () => {
    expect(Math.abs((await duration(mute)) - 1.0)).toBeLessThanOrEqual(0.1)
    expect(await videoSize(mute)).toEqual([108, 192])
    const png = join(folder, 'frame.png')
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', mute, '-frames:v', '1', png])
    const image = join(folder, 'frame.jpg')
    await jpeg(png, image)
    expect(existsSync(image)).toBe(true)
  })

  it('a file ffmpeg cannot read stops with one line naming the file', async () => {
    const broken = join(folder, 'broken.mp4')
    writeFileSync(broken, 'not a video')
    const error = await new FFmpeg().loudness(broken).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(MediaError)
    const message = (error as MediaError).message
    expect(message.startsWith(`${broken}: ffmpeg failed`)).toBe(true)
    expect(message).not.toContain('\n')
    expect(await videoSize(broken)).toBeNull()
  })
})

describe('a missing binary', () => {
  const empty: Runner = (args) => run(args)

  it('a missing ffprobe or ffmpeg stops with one message', async () => {
    const path = process.env.PATH
    process.env.PATH = mkdtempSync(join(tmpdir(), 'forge-media-empty-'))
    try {
      for (const [call, tool] of [
        [() => new FFmpeg(empty).hasAudio('reel.mp4'), 'ffprobe'],
        [() => new FFmpeg(empty).loudness('reel.mp4'), 'ffmpeg'],
        [() => duration('track.mp3'), 'ffprobe'],
        [() => jpeg('frame-1.png', 'frame-1.jpg'), 'ffmpeg'],
      ] as const) {
        await expect(call()).rejects.toThrow(MISSING(tool))
        expect(MISSING(tool)).toBe(`${tool} not found: install FFmpeg (ffmpeg and ffprobe) and put it on PATH`)
      }
    } finally {
      process.env.PATH = path
    }
  })

  it('FORGE_FFMPEG and FORGE_FFPROBE name the binaries, else PATH does', () => {
    expect(binary('ffmpeg', {})).toBe('ffmpeg')
    expect(binary('ffprobe', { FORGE_FFPROBE: '/opt/ffprobe' })).toBe('/opt/ffprobe')
    expect(binary('ffmpeg', { FORGE_FFMPEG: '  ' })).toBe('ffmpeg')
  })
})

describe('loopSeconds', () => {
  it('lasts loop_seconds as media_probe.loop_seconds does', () => {
    for (const [length, seconds] of golden<FormatCases>('format.json').loop_seconds) expect(loopSeconds(length)).toBe(seconds)
  })
})
