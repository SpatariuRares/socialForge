import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VoiceError, type VoiceEngine } from './service'

const source = fileURLToPath(new URL('../../../voice-clone/', import.meta.url))

/** The only part of Studio that knows how to launch the standalone worker. */
export function localVoiceEngine(cwd = source): VoiceEngine {
  async function run(files: string[], job: { operation: 'prepare' | 'speak' } & Record<string, unknown>) {
    const prepare = job.operation === 'prepare'
    if (!existsSync(join(cwd, 'src/worker.ts')) || !existsSync(join(cwd, 'node_modules/tsx'))) {
      throw new VoiceError(503, 'Install the Voice Clone package and its Node dependencies first.')
    }
    if (!prepare && !existsSync(join(cwd, '.venv/bin/python'))) {
      throw new VoiceError(503, 'Run npm run voice-clone -- setup on an Apple Silicon Mac first.')
    }
    const folder = await mkdtemp(join(tmpdir(), 'social-forge-voice-'))
    try {
      for (const [i, data] of files.entries()) {
        await writeFile(join(folder, prepare ? String(i) : 'reference.wav'), Buffer.from(data, 'base64'), { mode: 0o600 })
      }
      await new Promise<void>((resolve, reject) => {
        const child = execFile(process.execPath, ['--import', 'tsx', 'src/worker.ts', folder], {
          cwd, windowsHide: true, timeout: prepare ? 60_000 : 600_000,
        }, (error, _stdout, stderr) => {
          if (!error) return resolve()
          // Diagnostics may include local paths or parts of the input.
          if (stderr.includes('spawnSync ffmpeg ENOENT')) return reject(new VoiceError(503, 'Install FFmpeg to prepare a voice.'))
          if (stderr.includes('voice-clone setup') || stderr.includes('voice-clone -- setup')) {
            return reject(new VoiceError(503, 'Run npm run voice-clone -- setup to finish installing VoxCPM2.'))
          }
          if (stderr.includes('duration limit')) return reject(new VoiceError(422, 'Split the script into shorter takes.'))
          reject(prepare
            ? new VoiceError(422, 'Check that each selection contains audible speech and ends within the recording.')
            : new VoiceError(500, 'VoxCPM2 could not generate this take. Check the local setup and try a shorter script.'))
        })
        child.stdin?.on('error', reject).end(JSON.stringify(job))
      })
      return await readFile(join(folder, prepare ? 'result/reference.wav' : 'take.wav'))
    } finally {
      await rm(folder, { force: true, recursive: true })
    }
  }

  return {
    prepare: (clips, clean) => run(clips.map(c => c.audio), {
      operation: 'prepare', clean, clips: clips.map(({ start, end, transcript, prepared }) => ({ start, end, transcript, prepared })),
    }),
    speak: (voice, text, seed) => run([voice.audio], { operation: 'speak', text, transcript: voice.transcript, seed }),
  }
}
