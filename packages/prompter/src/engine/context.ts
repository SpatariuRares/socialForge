/** Context model: Parakeet, which writes the words that make sense. */

import sherpa from 'sherpa-onnx-node'
import { SAMPLE_RATE } from '../types.ts'
import type { ContextAnswer } from './words.ts'
import type { ModelPaths } from './models.ts'
import type { Answer } from './child.ts'

export function loadContext({ encoder, decoder, joiner, tokens }: ModelPaths, numThreads: number): Answer<ContextAnswer> {
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
    modelConfig: { transducer: { encoder, decoder, joiner }, tokens, numThreads, provider: 'cpu', modelType: 'nemo_transducer' },
  })
  return async (samples) => {
    const stream = recognizer.createStream()
    stream.acceptWaveform({ sampleRate: SAMPLE_RATE, samples })
    recognizer.decode(stream)
    const { text, tokens, timestamps, durations, ys_log_probs } = recognizer.getResult(stream)
    return { text, tokens, timestamps, durations, logProbs: ys_log_probs }
  }
}
