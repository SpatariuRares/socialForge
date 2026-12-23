/** The part of sherpa-onnx-node, which has no types of its own, that the prompter uses. */
declare module 'sherpa-onnx-node' {
  interface OfflineStream {
    acceptWaveform(sound: { sampleRate: number; samples: Float32Array }): void
  }
  interface OfflineResult {
    text: string
    /** Pieces of words: a piece that starts with a space starts a word. */
    tokens: string[]
    /** Seconds from the start of the sound, one per token. */
    timestamps: number[]
    durations: number[]
    ys_log_probs: number[]
  }
  class OfflineRecognizer {
    constructor(config: object)
    createStream(): OfflineStream
    decode(stream: OfflineStream): void
    getResult(stream: OfflineStream): OfflineResult
  }
  class Vad {
    constructor(config: object, bufferSizeInSeconds: number)
    acceptWaveform(samples: Float32Array): void
    isEmpty(): boolean
    isDetected(): boolean
    pop(): void
    reset(): void
  }
  // It is a CommonJS module: Node sees only its default export.
  const sherpa: { OfflineRecognizer: typeof OfflineRecognizer; Vad: typeof Vad }
  export default sherpa
}
