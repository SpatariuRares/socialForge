/** The process of one model: `child.ts <context | literal> <paths as JSON>`. Decoding blocks it, never the prompter. */

import { availableParallelism } from 'node:os'
import { SAMPLE_RATE } from '../types.ts'
import type { FromModel, ToModel } from './model.ts'
import type { ModelPaths } from './models.ts'

export type Answer<T> = (samples: Float32Array) => Promise<T>

const [, , kind, paths] = process.argv
const models = JSON.parse(paths!) as ModelPaths
const tell = (message: FromModel) => process.send!(message)

// The channel closes when the prompter ends, however it ends. Ctrl+C reaches the whole group: the prompter decides.
process.on('disconnect', () => process.exit())
process.on('SIGINT', () => {})

// Each native library is loaded only where it is used: they bring two different builds of ONNX Runtime.
async function load(): Promise<Answer<unknown>> {
  // The two models work at the same time: more threads than cores would slow both down. The literal one is the heavier.
  const threads = (share: number, most: number) => Math.min(most, Math.max(1, Math.floor(availableParallelism() * share)))
  if (kind === 'context') return (await import('./context.ts')).loadContext(models, threads(0.25, 2))
  return (await import('./literal.ts')).loadLiteral(models, threads(0.75, 4))
}

async function warm(): Promise<Answer<unknown>> {
  const answer = await load()
  // The first run is slower: better now than on the author's first phrase.
  await answer(new Float32Array(SAMPLE_RATE))
  return answer
}

const loading = warm()

let last: Promise<unknown> = loading
process.on('message', ({ id, samples }: ToModel) => {
  last = last.then(async () => {
    try {
      tell({ type: 'answer', id, answer: await (await loading)(samples) })
    } catch (error) {
      tell({ type: 'failed', id, reason: (error as Error).message })
    }
  })
})

loading.then(
  () => tell({ type: 'ready' }),
  (error: Error) => process.send!({ type: 'broken', reason: error.message } satisfies FromModel, () => process.exit(1)),
)
