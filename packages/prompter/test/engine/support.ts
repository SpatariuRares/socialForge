import type { Sounds } from '../../src/engine/align.ts'
import type { VoiceDetector } from '../../src/engine/phrases.ts'
import { SAMPLE_RATE } from '../../src/types.ts'

/** The vocabulary of the tests: the order of the entries is the index of each class. */
export const VOCABULARY = Object.fromEntries(['<pad>', '|', "'", ...'abcdefghilmnopqrstuvz', 'è', 'é'].map((entry, index) => [entry, index]))

const CLASSES = Object.keys(VOCABULARY).length

/**
 * What the literal model answers when it hears `frames`, one character per frame of 20 ms:
 * `_` is the blank, `|` the space. The character has probability 0.9, unless `odds` says otherwise.
 */
export function sounds(frames: string, odds: Record<number, Record<string, number>> = {}): Sounds {
  const logProbs = new Float32Array(frames.length * CLASSES).fill(Math.log(0.0001))
  ;[...frames].forEach((character, frame) => {
    const chances = odds[frame] ?? { [character]: 0.9 }
    for (const [letter, chance] of Object.entries(chances)) logProbs[frame * CLASSES + VOCABULARY[letter === '_' ? '<pad>' : letter]!] = Math.log(chance)
  })
  return { logProbs, frames: frames.length, classes: CLASSES }
}

/** Seconds of a voice (a tone of the given loudness) or, at 0, of silence. */
export const tone = (seconds: number, loudness = 0.5) =>
  Float32Array.from({ length: Math.round(seconds * SAMPLE_RATE) }, (_, i) => (i % 2 ? loudness : -loudness))

export const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((part) => [...part]))

/**
 * Hears a voice in any sound, with the delays of Silero in sherpa-onnx: it says so after 0.25 s
 * of voice and stops after 0.35 s of silence.
 */
export function loudnessDetector(): VoiceDetector {
  let voice = 0
  let silence = 0
  let speaking = false
  return {
    accept(window) {
      const loud = window.some((sample) => Math.abs(sample) > 0.01)
      voice = loud ? voice + window.length : 0
      silence = loud ? 0 : silence + window.length
      if (voice >= 0.25 * SAMPLE_RATE) speaking = true
      if (silence >= 0.35 * SAMPLE_RATE) speaking = false
      return speaking
    },
    reset() {
      voice = silence = 0
      speaking = false
    },
  }
}
