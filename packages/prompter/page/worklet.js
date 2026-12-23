// @ts-check
import { createResampler } from './resampler.js'

const RATE = 16_000
/** 100 ms. */
const PIECE = RATE / 10

registerProcessor(
  'microphone',
  class extends AudioWorkletProcessor {
    resample = createResampler(sampleRate, RATE)
    piece = new Int16Array(PIECE)
    filled = 0

    /** @param {Float32Array[][]} inputs */
    process([channels = []]) {
      const [first] = channels
      if (!first) return true
      const mono = first.map((_, index) => channels.reduce((sum, channel) => sum + /** @type {number} */ (channel[index]), 0) / channels.length)
      for (const sample of this.resample(mono)) {
        this.piece[this.filled++] = Math.max(-1, Math.min(1, sample)) * 32_767
        if (this.filled < PIECE) continue
        this.port.postMessage(this.piece, [this.piece.buffer])
        this.piece = new Int16Array(PIECE)
        this.filled = 0
      }
      return true
    }
  },
)
