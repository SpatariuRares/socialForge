import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { MAX_AUDIO_BYTES, MAX_FILES, MAX_TEXT, MAX_TRANSCRIPT, type ChannelVoice, type VoiceClip } from '../../shared/voice'

/** Ports for a desktop host and for the local Studio server. No HTTP, Vue or CLI defaults. */
export interface VoiceEngine {
  prepare(clips: VoiceClip[], clean: boolean): Promise<Buffer>
  speak(voice: ChannelVoice, text: string, seed: number): Promise<Buffer>
}

export class VoiceError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export function voiceKey(id: string, account: string, project: string) {
  // A legacy environment can call every project "default". Never key by that alone.
  return createHash('sha256').update(JSON.stringify([id, account.toLowerCase(), project])).digest('hex')
}

function checkClips(value: unknown): asserts value is VoiceClip[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_FILES) {
    throw new VoiceError(422, 'Select one to five recordings.')
  }
  let bytes = 0
  let seconds = 0
  for (const clip of value) {
    if (!clip || typeof clip.audio !== 'string' || !clip.audio || clip.audio.length % 4 !== 0 ||
        /[^A-Za-z0-9+/=]/.test(clip.audio) || clip.audio.slice(0, -2).includes('=') ||
        (clip.audio.at(-2) === '=' && clip.audio.at(-1) !== '=') ||
        (clip.prepared !== undefined && typeof clip.prepared !== 'boolean') ||
        !Number.isFinite(clip.start) || !Number.isFinite(clip.end) || clip.start < 0 ||
        clip.end <= clip.start || typeof clip.transcript !== 'string' ||
        !clip.transcript.trim() || clip.transcript.length > MAX_TRANSCRIPT) {
      throw new VoiceError(422, 'Check the audio, start, end and transcript of each recording.')
    }
    bytes += Buffer.byteLength(clip.audio, 'base64')
    seconds += clip.end - clip.start
  }
  if (bytes > MAX_AUDIO_BYTES) throw new VoiceError(413, 'Use up to 16 MB of recordings in total.')
  if (seconds < 3 || seconds > 30) throw new VoiceError(422, 'Choose 3 to 30 seconds in total.')
}

/** One engine per host. A job reserves it without blocking calendars or other reads. */
export function createVoices(root: string, engine: VoiceEngine) {
  let busy = false
  async function exclusive<T>(job: () => Promise<T>) {
    if (busy) throw new VoiceError(409, 'Another voice operation is running. Try again when it finishes.')
    busy = true
    try { return await job() } finally { busy = false }
  }

  return (key: string) => {
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid channel key')
    const file = join(root, key + '.json')
    async function read(): Promise<ChannelVoice | null> {
      try {
        const saved = JSON.parse(await readFile(file, 'utf8'))
        if (typeof saved?.revision !== 'string' || typeof saved.audio !== 'string' || !saved.audio ||
            typeof saved.transcript !== 'string' || !saved.transcript.trim() || !Number.isFinite(saved.seconds)) {
          throw new Error('Invalid voice')
        }
        return saved
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw new VoiceError(500, 'Could not read the voice for this channel.')
      }
    }
    async function current(revision: unknown) {
      const voice = await read()
      if (revision !== (voice?.revision ?? null)) {
        throw new VoiceError(409, 'This voice changed. Reload the page before continuing.')
      }
      return voice
    }
    return {
      key,
      read,
      save: (revision: unknown, clips: unknown, clean: boolean) => exclusive(async () => {
        checkClips(clips)
        await current(revision)
        const audio = await engine.prepare(clips, clean)
        const saved: ChannelVoice = {
          revision: randomUUID(), savedAt: new Date().toISOString(),
          seconds: clips.reduce((s, clip) => s + (clip.end - clip.start), 0),
          transcript: clips.map(c => c.transcript.trim()).join(' '),
          audio: audio.toString('base64'),
        }
        await mkdir(root, { recursive: true, mode: 0o700 })
        const temp = join(root, saved.revision + '.tmp')
        try {
          await writeFile(temp, JSON.stringify(saved), { flag: 'wx', mode: 0o600 })
          await current(revision)
          await rename(temp, file)
        } finally {
          await rm(temp, { force: true })
        }
        return saved
      }),
      remove: (revision: unknown) => exclusive(async () => {
        if (await current(revision)) await rm(file)
      }),
      speak: (revision: unknown, text: unknown, variation: boolean, seed: unknown = 42) => exclusive(async () => {
        const voice = await current(revision)
        if (!voice) throw new VoiceError(409, 'Add a voice to this channel first.')
        if (typeof text !== 'string' || !text.trim() || text.trim().length > MAX_TEXT) {
          throw new VoiceError(422, 'Enter up to 300 characters per take.')
        }
        if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
          throw new VoiceError(422, 'Use an unsigned 32-bit seed.')
        }
        return engine.speak(voice, text.trim(), variation ? Math.floor(Math.random() * 0x100000000) : seed)
      }),
    }
  }
}

export type Voices = ReturnType<typeof createVoices>
export type Channel = ReturnType<Voices>
