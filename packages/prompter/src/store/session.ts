/** One take as it is recorded: its moments in the post's `bloopers.json`, its audio in the user's data folder. */

import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import type { Director, Moment, Session } from '../../../../contracts/bloopers/bloopers.ts'
import { SAMPLE_RATE, type Draft } from '../types.ts'
import { audioFileOf, sessionsFolder } from './data.ts'
import { StoreError } from './errors.ts'
import { readBloopers, updateBloopers } from './file.ts'

export interface SessionStore {
  /** When it started, ISO 8601 with an offset: the id of the session in `bloopers.json`. */
  id: string
  /** The WAV of the session; null for a trial. */
  audioFile: string | null
  /** Writes a new moment, or the new version of a known one (same id). */
  save(moment: Moment): void
  /** Works after `close` too: the director answers once the take has ended. */
  saveDirector(director: Director): void
  audio(samples: Float32Array): void
  close(): void
}

/** `date` in the local time zone, to the second: 2026-12-23T18:30:00+01:00. */
function withOffset(date: Date): string {
  const minutes = -date.getTimezoneOffset()
  const local = new Date(date.getTime() + minutes * 60_000).toISOString().slice(0, 19)
  const two = (value: number): string => String(Math.floor(value)).padStart(2, '0')
  return `${local}${minutes < 0 ? '-' : '+'}${two(Math.abs(minutes) / 60)}:${two(Math.abs(minutes) % 60)}`
}

/** Every field a moment of the contract can have: what a new version of a moment replaces. Others were added by hand and stay. */
const MOMENT_FIELDS = new Set(['id', 'kind', 'session', 'clip', 'said', 'heard', 'words', 'repeated_by', 'verdict', 'about', 'about_session'])

const addedByHand = (moment: Moment): object => Object.fromEntries(Object.entries(moment).filter(([field]) => !MOMENT_FIELDS.has(field)))

/**
 * Starts the session of a take of `draft`; null is a trial, which writes nothing on disk.
 * Throws a StoreError before the recording starts when the post's `bloopers.json` cannot be read.
 */
export function openSession(draft: Draft | null, startedAt: Date): SessionStore {
  if (!draft) return { id: withOffset(startedAt), audioFile: null, save() {}, saveDirector() {}, audio() {}, close() {} }
  readBloopers(draft.folder)
  const { id, audioFile, audio, close } = openAudio(startedAt)

  const change = (edit: (session: Session) => void): void =>
    updateBloopers(draft.folder, (file) => {
      let session = file.sessions.find((one) => one.id === id)
      if (!session) file.sessions.push((session = { id, clip: null, moments: [], director: null }))
      edit(session)
    })

  return {
    id,
    audioFile,
    save(moment) {
      change(({ moments }) => {
        const at = moments.findIndex((one) => one.id === moment.id)
        if (at < 0) moments.push(moment)
        else moments[at] = { ...addedByHand(moments[at]!), ...moment }
      })
    },
    saveDirector(director) {
      change((session) => {
        session.director = director
      })
    },
    audio,
    close,
  }
}

const unwritable = (path: string, error: unknown): StoreError => new StoreError(`${path} cannot be written (${(error as Error).message})`)

/** The first free second from `startedAt` on, and its WAV open for writing: two sessions never share an id. */
function openAudio(startedAt: Date): Pick<SessionStore, 'id' | 'audio' | 'close'> & { audioFile: string } {
  const folder = sessionsFolder()
  try {
    // Only for the user: it is a private recording.
    mkdirSync(folder, { recursive: true, mode: 0o700 })
  } catch (error) {
    throw unwritable(folder, error)
  }
  for (let time = startedAt.getTime(); ; time += 1000) {
    const id = withOffset(new Date(time))
    const audioFile = audioFileOf(id)
    try {
      return { id, audioFile, ...wavWriter(audioFile) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw unwritable(audioFile, error)
    }
  }
}

const HEADER = 44

function wavHeader(bytes: number): Buffer {
  const header = Buffer.alloc(HEADER)
  header.write('RIFF', 0)
  header.writeUInt32LE(HEADER - 8 + bytes, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(SAMPLE_RATE, 24)
  header.writeUInt32LE(SAMPLE_RATE * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(bytes, 40)
  return header
}

/** A 16-bit mono WAV written as it comes. The header is written again with every chunk, so a crash leaves a file that plays. */
function wavWriter(path: string): Pick<SessionStore, 'audio' | 'close'> {
  const fd = openSync(path, 'wx', 0o600)
  let bytes = 0
  let open = true
  writeSync(fd, wavHeader(0), 0, HEADER, 0)
  return {
    audio(samples) {
      if (!open) return
      const chunk = Buffer.alloc(samples.length * 2)
      samples.forEach((sample, n) => chunk.writeInt16LE(Math.max(-32_768, Math.min(32_767, Math.round(sample * 32_768) || 0)), n * 2))
      try {
        writeSync(fd, chunk, 0, chunk.length, HEADER + bytes)
        bytes += chunk.length
        writeSync(fd, wavHeader(bytes), 0, HEADER, 0)
      } catch (error) {
        throw unwritable(path, error)
      }
    },
    close() {
      if (open) closeSync(fd)
      open = false
    },
  }
}
