/** Literal model: wav2vec2, which writes the sounds as they are. */

import ort from 'onnxruntime-node'
import type { Sounds } from './align.ts'
import type { ModelPaths } from './models.ts'
import type { Answer } from './child.ts'

/** Mean 0 and variance 1, as in the model's own preprocessing. */
function normalized(samples: Float32Array): Float32Array {
  const mean = samples.reduce((sum, sample) => sum + sample, 0) / samples.length
  const variance = samples.reduce((sum, sample) => sum + (sample - mean) ** 2, 0) / samples.length
  const deviation = Math.sqrt(variance + 1e-7)
  return samples.map((sample) => (sample - mean) / deviation)
}

/** Turns each row of scores into log probabilities, in place. */
function logSoftmax(scores: Float32Array, classes: number): void {
  for (let at = 0; at < scores.length; at += classes) {
    const row = scores.subarray(at, at + classes)
    const top = row.reduce((a, b) => Math.max(a, b))
    const total = top + Math.log(row.reduce((sum, score) => sum + Math.exp(score - top), 0))
    row.forEach((score, index) => (row[index] = score - total))
  }
}

export async function loadLiteral({ literal }: ModelPaths, numThreads: number): Promise<Answer<Sounds>> {
  const session = await ort.InferenceSession.create(literal, { intraOpNumThreads: numThreads })
  const [input, mask] = session.inputNames
  return async (samples) => {
    const shape = [1, samples.length]
    const { [session.outputNames[0]!]: output } = await session.run({
      [input!]: new ort.Tensor('float32', normalized(samples), shape),
      ...(mask && { [mask]: new ort.Tensor('int64', new BigInt64Array(samples.length).fill(1n), shape) }),
    })
    const [, frames, classes] = output!.dims as [number, number, number]
    const logProbs = Float32Array.from(output!.data as Float32Array)
    logSoftmax(logProbs, classes)
    return { logProbs, frames, classes }
  }
}
