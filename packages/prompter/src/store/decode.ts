/** The sound of an audio or video file, through ffmpeg (FORGE_FFMPEG, as in the forge, or the one on PATH). */

import { spawn } from 'node:child_process'
import { basename } from 'node:path'
import { StoreError } from './errors.ts'

/** The first audio track of `file`, mono at `rate` samples a second, from second 0 of the file: a track that starts later begins with silence. */
export function decode(file: string, rate: number): Promise<Int16Array> {
  const args = ['-v', 'error', '-nostdin', '-i', file, '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-']
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.FORGE_FFMPEG?.trim() || 'ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const chunks: Buffer[] = []
    let problem = ''
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => (problem += chunk))
    child.on('error', (error: NodeJS.ErrnoException) =>
      reject(new StoreError(error.code === 'ENOENT' ? 'ffmpeg not found: install FFmpeg and put it on PATH' : `ffmpeg cannot run (${error.message})`)),
    )
    child.on('close', (code) => {
      if (code !== 0) return reject(new StoreError(`${basename(file)} cannot be read: ${problem.trim().split(/\r?\n/)[0] || `ffmpeg stopped with ${code}`}`))
      const bytes = Buffer.concat(chunks)
      resolve(new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)))
    })
  })
}
