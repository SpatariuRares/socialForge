import sherpa from 'sherpa-onnx-node'
import { SAMPLE_RATE } from '../types.ts'
import { MIN_SILENCE, MIN_VOICE, WINDOW, type VoiceDetector } from './phrases.ts'

/** Silero, in this process: it takes well under a millisecond for each window of 32 ms. */
export function sileroDetector(model: string): VoiceDetector {
  const vad = new sherpa.Vad(
    {
      sileroVad: {
        model,
        threshold: 0.5,
        minSpeechDuration: MIN_VOICE,
        minSilenceDuration: MIN_SILENCE,
        // Long phrases are cut in phrases.ts: past its own limit Silero would change the length of the pauses.
        maxSpeechDuration: 100_000,
        windowSize: WINDOW,
      },
      sampleRate: SAMPLE_RATE,
      numThreads: 1,
      debug: false,
    },
    60,
  )
  return {
    accept(window) {
      vad.acceptWaveform(window)
      // Its own segments are not used: they lack the silence around the voice.
      while (!vad.isEmpty()) vad.pop()
      return vad.isDetected()
    },
    reset: () => vad.reset(),
  }
}
