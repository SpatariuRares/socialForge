/** One take as it is recorded: its moments in the post's `bloopers.json`, its audio in the user's data folder. */

import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import type { Director, Moment, Session } from '../../../../contracts/bloopers/bloopers.ts'
import { withOffset } from '../time.ts'
import { SAMPLE_RATE, type Draft, type SessionStore } from '../types.ts'
import { audioFileOf, sessionsFolder } from './data.ts'
import { Problem } from '../problem.ts'
import { readBloopers, updateBloopers } from './file.ts'

/** Every field a moment of the contract can have: what a new version of a moment replaces. Others were added by hand and stay. */
const MOMENT_FIELDS = new Set(['id', 'kind', 'session', 'clip', 'said', 'heard', 'words', 'repeated_by', 'verdict', 'about'])

/** A shorter take without moments was started by mistake. */
const SHORTEST_S = 3

const addedByHand = (moment: Moment): object => Object.fromEntries(Object.entries(moment).filter(([field]) => !MOMENT_FIELDS.has(field)))

/**
 * Starts the session of a take of `draft`.
 * Throws a Problem before the recording starts when the post's `bloopers.json` cannot be read.
 */
export function openSession(draft: Draft, startedAt: Date): SessionStore {
  readBloopers(draft.folder)
  const { id, audio, close, seconds } = openAudio(startedAt)
  let kept = false

  const change = (edit: (session: Session) => void): void =>
    updateBloopers(draft.folder, (file) => {
      let session = file.sessions.find((one) => one.id === id)
      if (!session) file.sessions.push((session = { id, clips: [], moments: [], director: null }))
      edit(session)
      kept = true
    })

  return {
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
    close() {
      close()
      // Without moments too: its clip is aligned, and the director writes, in the session.
      if (!kept && seconds() >= SHORTEST_S) change(() => {})
    },
  }
}

const unwritable = (path: string, error: unknown): Problem =>
  new Problem(
    `${path} cannot be written (${(error as Error).message})`,
    'Non riesco a salvare l’audio della ripresa su questo computer: controlla che il disco non sia pieno.',
  )

interface Wav extends Pick<SessionStore, 'audio' | 'close'> {
  /** How long it is so far. */
  seconds(): number
}

/** The first free second from `startedAt` on, and its WAV open for writing: two sessions never share an id. */
function openAudio(startedAt: Date): Wav & { id: string } {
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
      return { id, ...wavWriter(audioFile) }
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
function wavWriter(path: string): Wav {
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
    seconds: () => bytes / 2 / SAMPLE_RATE,
  }
}
