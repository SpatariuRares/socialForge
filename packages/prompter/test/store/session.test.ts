import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Bloopers, Director, Note, Repetition, Stumble } from '../../../../contracts/bloopers/bloopers.ts'
import { dataFolder, openSession } from '../../src/store/index.ts'
import type { Draft } from '../../src/types.ts'
import { folder, write } from './support.ts'

const STARTED = new Date('2026-12-23T17:30:00Z')
const LATER = new Date('2026-12-23T18:05:09Z')
const stumble: Stumble = { id: 1, kind: 'stumble', session: [1, 3], clip: null, said: 'la marea sale', heard: 'la mara sale', words: ['marea'] }
const repetition: Repetition = { id: 2, kind: 'repetition', session: [4, 6], clip: null, said: 'la marea sale' }
const note: Note = { id: 3, kind: 'note', session: [7, 8], clip: null, said: 'tieni questa', verdict: 'keep', about: { session: [4, 6], clip: null } }
const director: Director = { agent: 'claude', at: '2026-12-23T18:37:00+01:00', notes: [{ kind: 'keep', places: [{ session: [4, 6], clip: null }], text: 'Clear.' }] }

let data: string
let draft: Draft
beforeEach(() => {
  vi.stubEnv('TZ', 'Europe/Rome')
  data = folder()
  vi.stubEnv('PROMPTER_DATA', data)
  draft = { id: 'tides', title: 'Le maree', folder: join(folder(), 'tides') }
  write(join(draft.folder, 'copy.json'), {})
  return () => vi.unstubAllEnvs()
})

const file = () => join(draft.folder, 'bloopers.json')
const saved = () => JSON.parse(readFileSync(file(), 'utf8')) as Bloopers

describe('bloopers.json', () => {
  test('each moment is in the file as soon as it is saved, under the session that started then', () => {
    const session = openSession(draft, STARTED)
    expect(existsSync(file())).toBe(false)
    session.save(stumble)
    expect(saved()).toEqual({ schema_version: 1, sessions: [{ id: '2026-12-23T18:30:00+01:00', clips: [], moments: [stumble], director: null }] })
    session.save(repetition)
    session.save(note)
    expect(saved().sessions[0]!.moments).toEqual([stumble, repetition, note])
    expect(readdirSync(draft.folder).sort()).toEqual(['bloopers.json', 'copy.json'])
  })

  test('a moment saved again replaces the earlier one in its place', () => {
    const session = openSession(draft, STARTED)
    session.save(stumble)
    session.save(repetition)
    session.save({ ...stumble, repeated_by: 2 })
    expect(saved().sessions[0]!.moments).toEqual([{ ...stumble, repeated_by: 2 }, repetition])
    session.save(stumble)
    expect(saved().sessions[0]!.moments).toEqual([stumble, repetition])
  })

  test('the notes of the director are saved, also once the session is closed', () => {
    const session = openSession(draft, STARTED)
    session.save(stumble)
    session.close()
    session.saveDirector(director)
    expect(saved().sessions[0]).toMatchObject({ moments: [stumble], director })
  })

  test('a take without moments leaves its session too when it closes, or its clip could not be aligned', () => {
    const session = openSession(draft, STARTED)
    session.audio(new Float32Array(3 * 16_000))
    expect(existsSync(file())).toBe(false)
    session.close()
    session.close()
    expect(saved().sessions).toEqual([{ id: '2026-12-23T18:30:00+01:00', clips: [], moments: [], director: null }])
    session.saveDirector(director)
    expect(saved().sessions).toEqual([{ id: '2026-12-23T18:30:00+01:00', clips: [], moments: [], director }])
  })

  test('a start by mistake, of less than three seconds, leaves none', () => {
    const session = openSession(draft, STARTED)
    session.audio(new Float32Array(2 * 16_000))
    session.close()
    expect(existsSync(file())).toBe(false)
  })

  test('closing does not write again a session that is there', () => {
    const session = openSession(draft, STARTED)
    session.audio(new Float32Array(3 * 16_000))
    session.save(stumble)
    write(file(), { schema_version: 1, sessions: [] })
    session.close()
    expect(saved().sessions).toEqual([])
  })

  test('other sessions, hand edits and unknown fields made while recording are kept', () => {
    openSession(draft, STARTED).save(stumble)
    const second = openSession(draft, LATER)
    second.save(stumble)
    const edited = saved() as any
    edited.reviewed = true
    edited.sessions[0].moments[0].said = 'corrected by hand'
    edited.sessions[1].place = 'kitchen'
    edited.sessions[1].moments[0].comment = 'my favourite'
    write(file(), edited)
    second.save({ ...stumble, repeated_by: 2 })
    second.save(repetition)
    expect(saved()).toEqual({
      schema_version: 1,
      reviewed: true,
      sessions: [
        { id: '2026-12-23T18:30:00+01:00', clips: [], moments: [{ ...stumble, said: 'corrected by hand' }], director: null },
        { id: '2026-12-23T19:05:09+01:00', clips: [], place: 'kitchen', moments: [{ ...stumble, comment: 'my favourite', repeated_by: 2 }, repetition], director: null },
      ],
    })
  })

  test.each([
    ['broken JSON', '{ "schema_version": 1, "sess', 'not valid JSON'],
    ['another version', '{ "schema_version": 2, "sessions": [] }', 'unknown schema_version 2'],
  ])('a file with %s is never overwritten', (_, text, reason) => {
    const session = openSession(draft, STARTED)
    session.save(stumble)
    write(file(), text)
    const message = `${file()} cannot be read (${reason}): nothing is saved until it is fixed or moved away`
    expect(() => session.save(repetition)).toThrow(message)
    expect(() => session.saveDirector(director)).toThrow(message)
    expect(() => openSession(draft, LATER)).toThrow(message)
    expect(readFileSync(file(), 'utf8')).toBe(text)
    expect(readdirSync(draft.folder).sort()).toEqual(['bloopers.json', 'copy.json'])
  })

  test('a post folder moved away while recording is reported', () => {
    const session = openSession(draft, STARTED)
    rmSync(draft.folder, { recursive: true })
    expect(() => session.save(stumble)).toThrow(`${file()} cannot be written`)
  })
})

describe('the audio of the session', () => {
  const wav = () => join(data, 'sessions', '2026-12-23T18-30-00+01-00.wav')

  test('is a 16-bit mono 16 kHz WAV in the data folder, right after every chunk', () => {
    const session = openSession(draft, STARTED)
    session.audio(Float32Array.of(0, 0.5, -0.5))
    session.audio(Float32Array.of(1, -1, 2, -2))
    // Nothing is closed here: this is the file a crash would leave.
    const bytes = readFileSync(wav())
    expect(bytes.toString('latin1', 0, 4) + bytes.toString('latin1', 8, 16) + bytes.toString('latin1', 36, 40)).toBe('RIFFWAVEfmt data')
    expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8)
    expect([bytes.readUInt16LE(20), bytes.readUInt16LE(22), bytes.readUInt32LE(24), bytes.readUInt32LE(28), bytes.readUInt16LE(32), bytes.readUInt16LE(34)]).toEqual([1, 1, 16_000, 32_000, 2, 16])
    expect(bytes.readUInt32LE(40)).toBe(14)
    expect(Array.from({ length: 7 }, (_, n) => bytes.readInt16LE(44 + n * 2))).toEqual([0, 16_384, -16_384, 32_767, -32_768, 32_767, -32_768])
    session.close()
    session.close()
    expect(readFileSync(wav())).toEqual(bytes)
  })

  test('chunks that arrive after the close are left out', () => {
    const session = openSession(draft, STARTED)
    session.audio(Float32Array.of(0.5))
    session.close()
    session.audio(Float32Array.of(0.5))
    expect(readFileSync(wav()).length).toBe(46)
  })

  test('two sessions of the same second have their own id and file', () => {
    const first = openSession(draft, STARTED)
    const second = openSession(draft, STARTED)
    first.save(stumble)
    second.save(repetition)
    expect(saved().sessions.map(({ id, moments }) => [id, moments])).toEqual([['2026-12-23T18:30:00+01:00', [stumble]], ['2026-12-23T18:30:01+01:00', [repetition]]])
    expect(readdirSync(join(data, 'sessions'))).toEqual(['2026-12-23T18-30-00+01-00.wav', '2026-12-23T18-30-01+01-00.wav'])
  })
})

test('a data folder that cannot be made is reported before the take starts', () => {
  write(join(data, 'sessions'), 'a file')
  expect(() => openSession(draft, STARTED)).toThrow(`${join(data, 'sessions')} cannot be written`)
})

test('the data folder of each system', () => {
  expect(dataFolder({}, 'darwin')).toBe(join(homedir(), 'Library', 'Application Support', 'social-forge', 'prompter'))
  expect(dataFolder({}, 'linux')).toBe(join(homedir(), '.local', 'share', 'social-forge', 'prompter'))
  expect(dataFolder({ XDG_DATA_HOME: '/data' }, 'linux')).toBe(join('/data', 'social-forge', 'prompter'))
  expect(dataFolder({ APPDATA: '/roaming' }, 'win32')).toBe(join('/roaming', 'social-forge', 'prompter'))
  expect(dataFolder({ PROMPTER_DATA: '/mine', XDG_DATA_HOME: '/data' }, 'linux')).toBe(resolve('/mine'))
})
