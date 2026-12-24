import { existsSync } from 'node:fs'
import { mkdir, open, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, isAbsolute, join, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import * as z from 'zod/v4'
import type { Answered, Ran, StudioFetch } from './tools.ts'

const summary = z.object({
  revision: z.string().min(1), seconds: z.number(), savedAt: z.string(),
})
const state = z.object({ channel: z.string().min(1), voice: summary.nullable() })
const maxBytes = 16 * 1024 * 1024
type Clip = { file: string; start: number; end: number; transcript: string }
type Prepare = { clips: Clip[]; clean?: boolean }
type Speak = { text: string; out?: string; seed?: number; revision?: string }

class VoiceProblem extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

function checked({ status, body }: Answered) {
  if (status === 404) throw new VoiceProblem('Studio profile or Voice route missing. Check studio_profiles and the Studio version.', 404)
  if (status === 409) throw new VoiceProblem('The voice changed or the engine is busy. Check voice_clone_status before retrying.', 409)
  if (status === 503) throw new VoiceProblem('Check the local Voice Clone installation in Studio.', 503)
  if (status !== 200) throw new VoiceProblem('Studio refused the voice request. Check the selection and text in Voice.', status)
  return body
}

async function upload(clips: Clip[]) {
  if (clips.length > 5) throw new VoiceProblem('Choose at most five recordings.')
  let remaining = maxBytes
  const files = []
  for (const { file, start, end, transcript } of clips) {
    if (!isAbsolute(file)) throw new VoiceProblem('Use absolute recording paths.')
    const source = await open(file, 'r')
    try {
      const info = await source.stat()
      if (!info.isFile() || !info.size || info.size > remaining) throw new VoiceProblem('Use regular recordings totalling at most 16 MB.')
      const data = await source.readFile()
      remaining -= data.length
      if (remaining < 0) throw new VoiceProblem('Use at most 16 MB in total.')
      files.push({ audio: data.toString('base64'), start, end, transcript })
    } finally { await source.close() }
  }
  return files
}

async function saveTake(out: string, audio: unknown) {
  if (!Buffer.isBuffer(audio) || audio.length <= 44 || audio.toString('ascii', 0, 4) !== 'RIFF' ||
      audio.toString('ascii', 8, 12) !== 'WAVE') {
    throw new VoiceProblem('Studio did not return a WAV. Check the Studio version.', 502)
  }
  await mkdir(dirname(out), { recursive: true, mode: 0o700 })
  const file = await open(out, 'wx', 0o600)
  try {
    try { await file.writeFile(audio) } finally { await file.close() }
  } catch (error) {
    await unlink(out).catch(() => undefined)
    throw error
  }
}

function problem(error: unknown) {
  if (error instanceof VoiceProblem) return error
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'EEXIST') return new VoiceProblem('The WAV already exists. Choose another output path.', 409)
  if (code === 'ENOENT' || code === 'EACCES' || code === 'EPERM') return new VoiceProblem('Check the local file paths and permissions.')
  return new VoiceProblem('Cannot reach a compatible Studio. Start it with npm run studio and check STUDIO_URL.', 503)
}

/** Studio alone resolves references. No CLI profile lookup or fallback on this path. */
export function studioVoice(base: string, studio: StudioFetch) {
  const path = (id: string) => '/api/p/' + encodeURIComponent(id) + '/voice'
  async function read(id: string) {
    const url = new URL(base)
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password) {
      throw new VoiceProblem('Voice requires Studio on the local machine.')
    }
    const result = await studio(path(id) + '?view=status')
    // Strip all extra fields even with an older Studio that returns the full reference.
    return state.parse(checked(result))
  }
  return {
    async status(id: string): Promise<Answered> {
      try {
        const { voice } = await read(id)
        return { status: 200, body: { studioProfile: id, voice } }
      } catch (error) {
        const failure = problem(error)
        return { status: failure.status, body: { error: failure.message } }
      }
    },
    async run(id: string, input: Prepare | Speak): Promise<Ran> {
      const command = 'Studio Voice ' + ('clips' in input ? 'prepare ' : 'speak ') + id
      try {
        const { channel, voice } = await read(id)
        if ('clips' in input) {
          if (voice) throw new VoiceProblem('This channel already has a voice. Use Replace in Studio to change it.')
          const clips = await upload(input.clips)
          const result = await studio(path(id) + '?view=status', {
            method: 'POST', body: { channel, revision: null, clips, clean: input.clean === true },
          })
          const saved = z.object({ voice: summary }).parse(checked(result))
          return { command, exitCode: 0, stdout: JSON.stringify({ studioProfile: id, voice: saved.voice }), stderr: '' }
        }
        if (!voice) throw new VoiceProblem('No voice for this channel. Add one in Studio → Voice first.')
        if (input.revision !== undefined && input.revision !== voice.revision) {
          throw new VoiceProblem('The voice changed. Check voice_clone_status before generating.')
        }
        const home = process.env.VOICE_CLONE_HOME || join(homedir(), '.local/share/social-forge/voice-clone')
        const out = input.out ?? join(home, 'takes', 'studio-' + id + '-' + randomUUID() + '.wav')
        if (!isAbsolute(out) || extname(out).toLowerCase() !== '.wav') throw new VoiceProblem('Use an absolute .wav output path.')
        if (existsSync(out)) throw new VoiceProblem('The WAV already exists. Choose another output path.')
        const result = await studio(path(id) + '/speak', {
          method: 'POST', body: { channel, revision: voice.revision, text: input.text, seed: input.seed ?? 42 },
        })
        await saveTake(out, checked(result))
        return { command, exitCode: 0, stdout: out, stderr: '' }
      } catch (error) {
        return { command, exitCode: 1, stdout: '', stderr: problem(error).message }
      }
    },
  }
}
