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
const note: Note = { id: 3, kind: 'note', session: [18, 19], clip: null, said: 'tieni questa', verdict: 'keep', about: { session: [15, 17], clip: null } }
const director: Director = { agent: 'claude', at: '2026-12-23T18:37:00+01:00', notes: [{ kind: 'keep', places: [{ session: [12, 14.5], clip: null }, { session: [15, 17], clip: null }], text: 'Clear.' }] }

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

/** A place in `file`, within a video frame of these seconds. */
const at = (file: string, from: number, to: number) => ({ file, span: [expect.closeTo(from, 1), expect.closeTo(to, 1)] })
/** The note, itself and its phrase in the clips. */
const noted = (clip: unknown, about: unknown) => ({ ...note, clip, about: { session: [15, 17], clip: about } })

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
        clips: ['take1.m4a'],
        moments: [
          { ...stumble, clip: at('take1.m4a', 3.75, 6.25) },
          { ...repetition, clip: at('take1.m4a', 6.75, 8.75) },
          noted(at('take1.m4a', 9.75, 10.75), at('take1.m4a', 6.75, 8.75)),
        ],
        director: { ...director, notes: [{ ...director.notes[0], places: [
          { session: [12, 14.5], clip: at('take1.m4a', 3.75, 6.25) },
          { session: [15, 17], clip: at('take1.m4a', 6.75, 8.75) },
        ] }] },
      },
    ])
  })

  test('a clip started before the session', async () => {
    record(between(room, 20, 42))
    await alignSession(draft.folder, clipOf(join(clips, 'take1.wav'), phone(room)))
    expect(sessions()[0]!.moments[2]).toEqual(noted(at('take1.wav', 38, 39), at('take1.wav', 35, 37)))
  })

  test('the clips of one session, in any order: each one gives its places and leaves those of the others', async () => {
    record(between(room, 0, 34))
    const first = clipOf(join(clips, 'first.wav'), phone(between(room, 2, 14.7)))
    const second = clipOf(join(clips, 'second.wav'), phone(between(room, 17.5, 33)))
    await alignSession(draft.folder, second)
    expect(sessions()[0]).toMatchObject({ clips: ['second.wav'], moments: [stumble, repetition, noted(at('second.wav', 0.5, 1.5), null)] })
    await alignSession(draft.folder, first)
    const both = text()
    expect(sessions()[0]).toMatchObject({
      clips: ['first.wav', 'second.wav'],
      moments: [{ ...stumble, clip: at('first.wav', 10, 12.5) }, repetition, noted(at('second.wav', 0.5, 1.5), null)],
      director: { notes: [{ places: [{ clip: at('first.wav', 10, 12.5) }, { clip: null }] }] },
    })
    await alignSession(draft.folder, second)
    await alignSession(draft.folder, first)
    expect(text()).toBe(both)
  })

  test('what the phone cut in two is in the clip with the longer part', async () => {
    record(between(room, 0, 34))
    // The repetition goes from 15 to 17: the phone paused after its first half second.
    const first = clipOf(join(clips, 'first.wav'), phone(between(room, 2, 15.5)))
    const second = clipOf(join(clips, 'second.wav'), phone(between(room, 15.5, 33)))
    const expected = [{ clip: at('first.wav', 10, 12.5) }, { clip: at('second.wav', 0, 1.5) }, noted(at('second.wav', 2.5, 3.5), at('second.wav', 0, 1.5))]
    for (const clip of [first, second, first]) await alignSession(draft.folder, clip)
    expect(sessions()[0]).toMatchObject({ clips: ['first.wav', 'second.wav'], moments: expected })
  })

  test('a second clip of the same sound is refused, until the first is taken off the list', async () => {
    record(between(room, 0, 34))
    await alignSession(draft.folder, clipOf(join(clips, 'take1.wav'), phone(between(room, 8.25, 32))))
    const before = text()
    const trimmed = clipOf(join(clips, 'trimmed.wav'), phone(between(room, 10, 32)))
    await expect(alignSession(draft.folder, trimmed)).rejects.toThrow(
      /^trimmed\.wav and take1\.wav both hold seconds 12 to 14\.5 of session 2026-12-23T18:30:00\+01:00: nothing was written\. To use trimmed\.wav instead, take take1\.wav off the `clips` of the session and align again$/,
    )
    expect(text()).toBe(before)
    write(file(), before.replace('"take1.wav"\n', '\n'))
    await alignSession(draft.folder, trimmed)
    expect(sessions()[0]).toMatchObject({ clips: ['trimmed.wav'], moments: [{ clip: at('trimmed.wav', 2, 4.5) }, {}, noted(at('trimmed.wav', 8, 9), at('trimmed.wav', 5, 7))] })
  })

  test('of several sessions, the one that matches or the one asked for', async () => {
    record(speech(20, 1), { at: '2026-12-23T17:00:00Z' })
    record(between(room, 0, 24), { at: '2026-12-23T17:30:00Z' })
    record(between(room, 26, 43), { at: '2026-12-23T18:00:00Z' })
    const before = text()
    const clip = clipOf(join(clips, 'take2.wav'), phone(between(room, 2, 22)))
    expect(await alignSession(draft.folder, clip)).toMatchObject({ session: '2026-12-23T18:30:00+01:00', others: [] })
    expect(sessions().map((session) => session.clips)).toEqual([[], ['take2.wav'], []])
    expect(sessions()[0]).toEqual(JSON.parse(before).sessions[0])

    write(file(), before)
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
