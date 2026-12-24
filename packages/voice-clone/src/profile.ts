import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface Clip {
  file: string
  prepared?: boolean
  start: number
  end: number
  transcript: string
}

// VoxCPM2's encoder works at 16 kHz. Keep the two ends of each cut quiet.
const RATE = 16_000
const MAX_SECONDS = 30

function ffmpeg(args: string[], input?: Buffer): Buffer {
  const result = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-n', ...args], {
    input, maxBuffer: RATE * MAX_SECONDS * 4 + 65536,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr.toString().trim() || 'FFmpeg failed')
  return result.stdout
}

function decode(clip: Clip, clean: boolean): Buffer {
  const duration = clip.end - clip.start
  const filter = ['aresample=16000']
  if (!clip.prepared || clean) filter.push('highpass=f=78')
  if (clean) filter.push('afftdn=nr=16:nf=-31:gs=5', 'agate=threshold=0.024:ratio=2:range=0.3:attack=4:release=100')
  const pcm = ffmpeg([
    '-ss', String(clip.start), '-protocol_whitelist', 'file',
    '-format_whitelist', 'wav,mp3,mov,mp4,m4a,3gp,3g2,mj2,ogg,flac,matroska,webm,aac,aiff',
    '-i', clip.file, '-t', String(duration), '-map', '0:a:0',
    '-af', filter.join(','), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', 'pipe:1',
  ])
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4)
  if (samples.length < (duration - 0.05) * RATE) throw new Error('Clip extends past the recording')
  let peak = 0
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
  if (!Number.isFinite(peak) || peak < 0.001) throw new Error('Clip is silent or invalid')
  if (clip.prepared && !clean) return pcm
  const fade = RATE * 0.015
  for (let i = 0; i < samples.length; i++) {
    samples[i] = samples[i]! * (0.8 / peak) * Math.min(1, i / fade, (samples.length - 1 - i) / fade)
  }
  return pcm
}

export function prepare(directory: string, clips: Clip[], clean: boolean): void {
  let seconds = 0
  for (const { start, end, transcript } of clips) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      throw new Error('Expected finite clip times in seconds, with 0 <= start < end')
    }
    if (!transcript.trim()) throw new Error('Each clip needs its exact transcript')
    seconds += end - start
  }
  if (seconds < 3 || seconds > MAX_SECONDS) throw new Error('Choose 3 to 30 seconds of speech in total')
  const pcm = Buffer.concat(clips.map(clip => decode(clip, clean)))
  mkdirSync(dirname(directory), { recursive: true, mode: 0o700 })
  // Reserve the name before writing so an existing profile can never be replaced.
  mkdirSync(directory, { mode: 0o700 })
  try {
    const reference = join(directory, 'reference.wav')
    ffmpeg(['-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0',
      '-c:a', 'pcm_s16le', reference], pcm)
    chmodSync(reference, 0o600)
    const transcript = clips.map(c => c.transcript.trim()).join(' ')
    writeFileSync(join(directory, 'transcript.txt'), transcript + '\n', { flag: 'wx', mode: 0o600 })
  } catch (error) {
    rmSync(directory, { recursive: true, force: true })
    throw error
  }
}
