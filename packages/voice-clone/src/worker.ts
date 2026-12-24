/** One private job per process. The host owns the workspace and removes it
 * even if the worker fails. No profile lookup or UI state in this process. */
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { prepare, type Clip } from './profile.ts'
import { voxcpm2 } from './engine.ts'

type Job =
  | { operation: 'prepare'; clips: Omit<Clip, 'file'>[]; clean: boolean }
  | { operation: 'speak'; text: string; transcript: string; seed: number }

const folder = process.argv[2]
if (!folder) throw new Error('Missing job folder')
const job: Job = JSON.parse(readFileSync(0, 'utf8'))
if (job.operation === 'prepare') {
  const clips = job.clips.map(({ start, end, transcript, prepared }, i) => ({
    file: join(folder, String(i)), start, end, transcript, prepared,
  }))
  prepare(join(folder, 'result'), clips, job.clean)
} else if (job.operation === 'speak') {
  voxcpm2({
    command: 'speak', text: job.text, prompt: job.transcript, seed: job.seed,
    reference: join(folder, 'reference.wav'), output: join(folder, 'take.wav'),
  })
} else {
  throw new Error('Unknown voice operation')
}
