/** Cuts the sound of the microphone into phrases, from one pause to the next. Positions are samples from the session's start. */

import { SAMPLE_RATE } from '../types.ts'

/** The samples a detector takes at a time. */
export const WINDOW = 512

/** The voice a detector needs before it says that there is some, in seconds. */
export const MIN_VOICE = 0.25
/** The silence that closes a phrase. */
export const MIN_SILENCE = 0.35

/** Voice activity: true from MIN_VOICE after the voice starts to MIN_SILENCE after it stops. */
export interface VoiceDetector {
  accept(window: Float32Array): boolean
  reset(): void
}

export interface Phrase {
  start: number
  end: number
  samples: Float32Array
  /** The seconds of sound that had to go by, after the end of the speech, to know that it had ended. */
  waited: number
}

export interface PhraseEvents {
  /** `at` in seconds. */
  speaking(speaking: boolean, at: number): void
  phrase(phrase: Phrase): void
}

const samples = (seconds: number) => Math.round(seconds * SAMPLE_RATE)

/** Silence kept around the voice: without it the literal model loses the first syllable. */
const BEFORE = samples(0.3)
const AFTER = samples(0.15)
const LONGEST = samples(12)
/** The last samples are kept for the longest phrase and for the pace. */
const KEPT = 2 * LONGEST

export function rms(samples: Float32Array): number {
  return Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)
}

/** The middle of the quietest tenth of a second. */
function quietest(audio: Float32Array): number {
  const length = samples(0.1)
  let best = 0
  let least = Infinity
  for (let at = 0; at + length <= audio.length; at += samples(0.02)) {
    const loudness = rms(audio.subarray(at, at + length))
    if (loudness < least) [best, least] = [at, loudness]
  }
  return best + length / 2
}

export function cutPhrases(detector: VoiceDetector, events: PhraseEvents) {
  /** The last sounds; the first one is at the position `kept`. */
  let audio = new Float32Array(2 * KEPT)
  let kept = 0
  let now = 0
  let waiting = new Float32Array(0)
  /** Where the phrase in progress starts; null in a silence. */
  let start: number | null = null
  let lastEnd = 0

  const remember = (window: Float32Array) => {
    if (now - kept + window.length > audio.length) {
      audio.copyWithin(0, now - kept - KEPT, now - kept)
      kept = now - KEPT
    }
    audio.set(window, now - kept)
    now += window.length
  }

  const between = (from: number, to: number) => audio.slice(Math.max(0, from - kept), to - kept)

  const close = (end: number, waited: number) => {
    events.phrase({ start: start!, end, samples: between(start!, end), waited })
    lastEnd = end
  }

  const listen = (window: Float32Array) => {
    remember(window)
    const voice = detector.accept(window)
    if (voice && start === null) {
      const voiceStart = Math.max(lastEnd, now - samples(MIN_VOICE) - WINDOW)
      start = Math.max(lastEnd, voiceStart - BEFORE)
      events.speaking(true, voiceStart / SAMPLE_RATE)
    } else if (!voice && start !== null) {
      const voiceEnd = now - samples(MIN_SILENCE)
      events.speaking(false, voiceEnd / SAMPLE_RATE)
      // The longest phrase may have been cut in this very silence: nothing is left to close.
      if (voiceEnd > start) close(voiceEnd + AFTER, MIN_SILENCE)
      start = null
    } else if (start !== null && now - start >= LONGEST) {
      const from = start + LONGEST / 2
      const cut = from + quietest(between(from, now - WINDOW))
      close(cut, 0)
      start = cut
    }
  }

  return {
    feed(incoming: Float32Array) {
      const all = new Float32Array(waiting.length + incoming.length)
      all.set(waiting)
      all.set(incoming, waiting.length)
      let at = 0
      for (; at + WINDOW <= all.length; at += WINDOW) listen(all.subarray(at, at + WINDOW))
      waiting = all.slice(at)
    },
    /** Closes the phrase in progress. The clock goes on. */
    end() {
      remember(waiting)
      waiting = new Float32Array(0)
      if (start !== null) {
        events.speaking(false, now / SAMPLE_RATE)
        close(now, 0)
        start = null
      }
      detector.reset()
    },
    between,
    /** The samples heard so far. */
    get now() {
      return now
    },
    /** Where the phrase in progress starts; null in a silence. */
    get start() {
      return start
    },
  }
}
