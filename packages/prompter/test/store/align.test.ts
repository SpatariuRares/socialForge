import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Bloopers, Director, Note, Repetition, Session, Stumble } from '../../../../contracts/bloopers/bloopers.ts'
import { alignSession, openSession } from '../../src/store/index.ts'
import type { Draft } from '../../src/types.ts'
import { folder, write } from './support.ts'

const RATE = 16_000
const found = spawnSync('ffmpeg', ['-version']).status === 0

/** Repeatable noise from -1 to 1. */
function noise(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 2 ** 32
    return state / 2 ** 31 - 1
  }
}

/** Something like speech: bursts of noise of random length, loudness and tone, with pauses. */
function speech(seconds: number, seed: number): Float32Array {
  const random = noise(seed)
  const samples = new Float32Array(seconds * RATE)
  for (let at = 0; at < samples.length; ) {
    const length = Math.round((0.06 + 0.12 * (random() + 1)) * RATE)
    const loud = random() < -0.4 ? 0 : 0.1 + 0.2 * (random() + 1)
    const tone = 0.1 + 0.4 * (random() + 1)
    let low = 0
    for (let n = 0; n < length && at + n < samples.length; n++) {
      low += tone * (random() - low)
      samples[at + n] = low * loud * Math.sin((Math.PI * n) / length)
    }
    at += length
  }
  return samples
}

/** The same sound from another microphone: quieter, duller, with an echo and its own noise. */
function phone(samples: Float32Array): Float32Array {
  const random = noise(99)
  let low = 0
  return samples.map((_, n) => {
    low += 0.4 * (samples[n]! + 0.4 * (samples[n - 250] ?? 0) - low)
    return low * 0.2 + random() * 0.004
  })
}

const between = (samples: Float32Array, from: number, to: number) => samples.slice(Math.round(from * RATE), Math.round(to * RATE))

/** `samples` as a clip: a WAV, or what ffmpeg makes of it for the extension of `path`. */
function clipOf(path: string, samples: Float32Array): string {
  const wav = Buffer.alloc(44 + samples.length * 2)
  wav.write('RIFF    WAVEfmt ')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(RATE, 24)
  wav.writeUInt32LE(RATE * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(samples.length * 2, 40)
  samples.forEach((sample, n) => wav.writeInt16LE(Math.round(sample * 32_767), 44 + n * 2))
  if (path.endsWith('.wav')) writeFileSync(path, wav)
  else spawnSync('ffmpeg', ['-v', 'error', '-i', '-', path], { input: wav })
  return path
}

const stumble: Stumble = { id: 1, kind: 'stumble', session: [12, 14.5], clip: null, said: 'la marea sale', heard: 'la mara sale', words: ['marea'], repeated_by: 2 }
const repetition: Repetition = { id: 2, kind: 'repetition', session: [15, 17], clip: null, said: 'la marea sale' }
const note: Note = { id: 3, kind: 'note', session: [18, 19], clip: null, said: 'tieni questa', verdict: 'keep', about: [15, 17] }
const director: Director = { agent: 'claude', at: '2026-12-23T18:37:00+01:00', notes: [{ kind: 'keep', session: [15, 17], clip: null, text: 'Clear.' }] }

let draft: Draft
let clips: string
beforeEach(() => {
  vi.stubEnv('TZ', 'Europe/Rome')
  vi.stubEnv('PROMPTER_DATA', folder())
  draft = { id: 'tides', title: 'Le maree', folder: folder() }
  clips = folder()
  return () => vi.unstubAllEnvs()
})

const file = () => join(draft.folder, 'bloopers.json')
const text = () => readFileSync(file(), 'utf8')
const sessions = () => (JSON.parse(text()) as Bloopers).sessions

/** A session as the prompter leaves it at the end of a take. */
function record(samples: Float32Array, { at = '2026-12-23T17:30:00Z', moments = [stumble, repetition, note] as Session['moments'] } = {}) {
  const session = openSession(draft, new Date(at))
  for (let n = 0; n < samples.length; n += 4096) session.audio(samples.subarray(n, n + 4096))
  moments.forEach(session.save)
  session.saveDirector(director)
  session.close()
}

/** Within a video frame of `expected`. */
const near = (expected: [number, number]) => expected.map((second) => expect.closeTo(second, 1))

describe.skipIf(!found)('with ffmpeg', () => {
  const room = speech(44, 7)

  test('a clip started after the session: every time is given in seconds of the clip', async () => {
    record(between(room, 0, 34))
    const done = await alignSession(draft.folder, clipOf(join(clips, 'take1.m4a'), phone(between(room, 8.25, 32))))
    expect(done).toMatchObject({ session: '2026-12-23T18:30:00+01:00', clip: 'take1.m4a', offset: expect.closeTo(-8.25, 1), others: [] })
    expect(done.confidence).toBeGreaterThan(0.5)
    expect(sessions()).toEqual([
      {
        id: '2026-12-23T18:30:00+01:00',
        clip: 'take1.m4a',
        moments: [
          { ...stumble, clip: near([3.75, 6.25]) },
          { ...repetition, clip: near([6.75, 8.75]) },
          { ...note, clip: near([9.75, 10.75]), about: near([6.75, 8.75]), about_session: [15, 17] },
        ],
        director: { ...director, notes: [{ ...director.notes[0], clip: near([6.75, 8.75]) }] },
      },
    ])
  })

  test('a clip started before the session', async () => {
    record(between(room, 20, 42))
    await alignSession(draft.folder, clipOf(join(clips, 'take1.wav'), phone(room)))
    expect(sessions()[0]!.moments[2]).toEqual({ ...note, clip: near([38, 39]), about: near([35, 37]), about_session: [15, 17] })
  })

  test('running it again writes the same file, and another clip starts from the session again', async () => {
    record(between(room, 0, 34))
    const first = clipOf(join(clips, 'take1.wav'), phone(between(room, 8.25, 32)))
    await alignSession(draft.folder, first)
    const once = text()
    await alignSession(draft.folder, first)
    expect(text()).toBe(once)
    await alignSession(draft.folder, clipOf(join(clips, 'take1-trimmed.wav'), phone(between(room, 10, 32))))
    expect(sessions()[0]!.moments[2]).toEqual({ ...note, clip: near([8, 9]), about: near([5, 7]), about_session: [15, 17] })
  })

  test('a note already in seconds of the clip, without the seconds of the session, is not moved twice', async () => {
    const aligned: Note = { ...note, clip: [9.75, 10.75], about: [6.75, 8.75] }
    record(between(room, 0, 34), { moments: [aligned] })
    await alignSession(draft.folder, clipOf(join(clips, 'take1.wav'), phone(between(room, 8.25, 32))))
    expect(sessions()[0]!.moments[0]).toEqual({ ...note, clip: near([9.75, 10.75]), about: near([6.75, 8.75]), about_session: near([15, 17]) })
  })

  test('what is not in the clip has no seconds there, and what is partly in it has that part', async () => {
    record(between(room, 0, 34))
    // The phone starts in the middle of the repetition.
    await alignSession(draft.folder, clipOf(join(clips, 'late.wav'), phone(between(room, 16, 32))))
    expect(sessions()[0]!.moments).toEqual([stumble, { ...repetition, clip: [0, expect.closeTo(1, 1)] }, { ...note, clip: near([2, 3]), about: [0, expect.closeTo(1, 1)], about_session: [15, 17] }])
    // Between the repetition and the note: the phrase of the note is lost, not forgotten.
    await alignSession(draft.folder, clipOf(join(clips, 'later.wav'), phone(between(room, 17.5, 32))))
    expect(sessions()[0]!.moments.slice(1)).toEqual([repetition, { ...note, clip: near([0.5, 1.5]), about: null, about_session: [15, 17] }])
    // After the note: it is as it was before align.
    await alignSession(draft.folder, clipOf(join(clips, 'latest.wav'), phone(between(room, 22, 34))))
    expect(sessions()[0]!).toMatchObject({ clip: 'latest.wav', moments: [stumble, repetition, note] })
    await alignSession(draft.folder, clipOf(join(clips, 'whole.wav'), phone(between(room, 0, 32))))
    expect(sessions()[0]!.moments[2]).toEqual({ ...note, clip: near([18, 19]), about: near([15, 17]), about_session: [15, 17] })
  })

  test('of several sessions, the one that matches or the one asked for', async () => {
    record(speech(20, 1), { at: '2026-12-23T17:00:00Z' })
    record(between(room, 0, 24), { at: '2026-12-23T17:30:00Z' })
    record(between(room, 26, 43), { at: '2026-12-23T18:00:00Z' })
    const untouched = sessions()[0]
    const clip = clipOf(join(clips, 'take2.wav'), phone(between(room, 2, 22)))
    expect(await alignSession(draft.folder, clip)).toMatchObject({ session: '2026-12-23T18:30:00+01:00', others: [] })
    expect(sessions().map((session) => session.clip)).toEqual([null, 'take2.wav', null])
    expect(sessions()[0]).toEqual(untouched)

    const both = clipOf(join(clips, 'both.wav'), phone(room))
    expect(await alignSession(draft.folder, both)).toMatchObject({ session: '2026-12-23T18:30:00+01:00', others: ['2026-12-23T19:00:00+01:00'] })
    expect(await alignSession(draft.folder, both, { session: '2026-12-23T19:00:00+01:00' })).toMatchObject({ offset: expect.closeTo(26, 1) })
    await expect(alignSession(draft.folder, both, { session: 'tomorrow' })).rejects.toThrow(`${file()} has no session tomorrow`)
  })

  test('a clip of something else is refused and nothing is written', async () => {
    record(between(room, 0, 34))
    const before = text()
    const other = clipOf(join(clips, 'other.wav'), phone(speech(24, 3)))
    await expect(alignSession(draft.folder, other)).rejects.toThrow(/^other\.wav does not clearly match the audio of session 2026-12-23T18:30:00\+01:00 \(confidence 0\.\d\d\): nothing was written$/)
    const silence = clipOf(join(clips, 'silence.wav'), new Float32Array(20 * RATE))
    await expect(alignSession(draft.folder, silence)).rejects.toThrow('silence.wav does not clearly match')
    expect(text()).toBe(before)
  })

  test('a sound that repeats fits in many places and is refused', async () => {
    const bar = speech(2, 5)
    const loop = Float32Array.from({ length: 30 * RATE }, (_, n) => bar[n % bar.length]!)
    record(loop)
    await expect(alignSession(draft.folder, clipOf(join(clips, 'loop.wav'), phone(between(loop, 6, 26))))).rejects.toThrow('does not clearly match')
  })

  test('a file that ffmpeg cannot read, or without sound, is reported in one line', async () => {
    record(between(room, 0, 10))
    const broken = write(join(clips, 'broken.mp4'), 'not a video')
    await expect(alignSession(draft.folder, broken)).rejects.toThrow(/^broken\.mp4 cannot be read: [^\n]+$/)
    const mute = join(clips, 'mute.mp4')
    spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=size=32x32:duration=1', mute])
    await expect(alignSession(draft.folder, mute)).rejects.toThrow(/^mute\.mp4 cannot be read: [^\n]+$/)
  })

  test('a session whose audio is not on this computer is named', async () => {
    record(between(room, 0, 10))
    const audioFile = join(process.env.PROMPTER_DATA!, 'sessions', '2026-12-23T18-30-00+01-00.wav')
    rmSync(audioFile)
    await expect(alignSession(draft.folder, clipOf(join(clips, 'take1.wav'), between(room, 0, 10)))).rejects.toThrow(`no audio on this computer for session 2026-12-23T18:30:00+01:00 (${audioFile})`)
  })
})

test('without ffmpeg it says so', async () => {
  record(new Float32Array(100))
  vi.stubEnv('FORGE_FFMPEG', join(clips, 'no-ffmpeg'))
  await expect(alignSession(draft.folder, write(join(clips, 'take1.mp4'), ''))).rejects.toThrow('ffmpeg not found: install FFmpeg and put it on PATH')
})

test('without a clip or a session to align it says so', async () => {
  const clip = join(clips, 'take1.mp4')
  await expect(alignSession(draft.folder, clip)).rejects.toThrow(`no clip at ${clip}`)
  write(clip, '')
  await expect(alignSession(draft.folder, clip)).rejects.toThrow(`${file()} has no session to align`)
})
