/** Lays the words of the context model on the sounds of the literal one (CTC forced alignment). */

import type { HeardWord } from '../types.ts'
import { lettersOf } from './spelling.ts'

/** One frame of the literal model lasts 20 ms. */
const FRAME = 0.02

/** A sound within 0.2 s of a word belongs to it: a repeated syllable falls outside the letters of the word. */
const NEAR = 10

/** The literal model's answer: `frames` rows of `classes` log probabilities. */
export interface Sounds {
  logProbs: Float32Array
  frames: number
  classes: number
}

/** A word of the context model. Times are seconds from the start of the phrase. */
export interface ContextWord {
  word: string
  start: number
  end: number
  confidence: number | null
}

export interface Alphabet {
  blank: number
  bar: number
  /** The character of each class; undefined for the special ones. */
  characters: (string | undefined)[]
  /** The classes that count as a letter: both accents, because writers mix them up. */
  classesOf: Map<string, number[]>
}

export function readAlphabet(vocabulary: Record<string, number>): Alphabet {
  const characters: (string | undefined)[] = []
  const classesOf = new Map<string, number[]>()
  for (const [entry, index] of Object.entries(vocabulary)) {
    if ([...entry].length !== 1 || entry === '|') continue
    characters[index] = entry
    const twin = entry.normalize('NFD').replace(/[\u0300\u0301]/g, (accent) => (accent === '\u0300' ? '\u0301' : '\u0300')).normalize('NFC')
    classesOf.set(entry, [entry, ...(twin === entry ? [] : [twin])].flatMap((letter) => vocabulary[letter] ?? []))
  }
  return { blank: vocabulary['<pad>'] ?? 0, bar: vocabulary['|']!, characters, classesOf }
}

interface Sign {
  character: string
  frame: number
}

/** The most likely class of each frame, joined as CTC does. */
function signs(sounds: Sounds, alphabet: Alphabet): Sign[] {
  const { logProbs, frames, classes } = sounds
  const found: Sign[] = []
  let last = alphabet.blank
  for (let frame = 0; frame < frames; frame += 1) {
    let best = 0
    for (let index = 1; index < classes; index += 1) {
      if (logProbs[frame * classes + index]! > logProbs[frame * classes + best]!) best = index
    }
    const character = best === alphabet.bar ? ' ' : alphabet.characters[best]
    if (best !== last && character !== undefined) found.push({ character, frame })
    last = best
  }
  return found
}

/** The text of the literal model. */
export function written(sounds: Sounds, alphabet: Alphabet): string {
  return signs(sounds, alphabet).map((sign) => sign.character).join('').replace(/ +/g, ' ').trim()
}

interface Target {
  classes: number[]
  /** The word the letter belongs to; -1 for the space between two words. */
  word: number
}

/** The target of each frame (-1 on a blank) on the most likely path through all of them; null when they do not fit. */
function align(targets: Target[], { logProbs, frames, classes }: Sounds, blank: number): Int32Array | null {
  // States alternate blanks and targets: the target `n` is the state 2n + 1.
  const states = 2 * targets.length + 1
  const came = new Uint8Array(frames * states)
  let scores = new Float64Array(states).fill(-Infinity)
  const emission = (frame: number, state: number) => {
    if (state % 2 === 0) return logProbs[frame * classes + blank]!
    return Math.max(...targets[(state - 1) / 2]!.classes.map((index) => logProbs[frame * classes + index]!))
  }
  for (let frame = 0; frame < frames; frame += 1) {
    const next = new Float64Array(states).fill(-Infinity)
    for (let state = 0; state < states; state += 1) {
      let best = frame === 0 && state < 2 ? 0 : scores[state]!
      let step = 0
      if (frame > 0 && state > 0 && scores[state - 1]! > best) {
        best = scores[state - 1]!
        step = 1
      }
      // The blank between two targets can be skipped, unless they would melt into one.
      if (frame > 0 && state > 2 && state % 2 === 1 && scores[state - 2]! > best) {
        const target = (state - 1) / 2
        if (targets[target]!.classes[0] !== targets[target - 1]!.classes[0]) {
          best = scores[state - 2]!
          step = 2
        }
      }
      if (best === -Infinity) continue
      next[state] = best + emission(frame, state)
      came[frame * states + state] = step
    }
    scores = next
  }
  let state = scores[states - 1]! > scores[states - 2]! ? states - 1 : states - 2
  if (scores[state] === -Infinity) return null
  const path = new Int32Array(frames)
  for (let frame = frames - 1; frame >= 0; frame -= 1) {
    path[frame] = state % 2 === 1 ? (state - 1) / 2 : -1
    state -= came[frame * states + state]!
  }
  return path
}

function targetsOf(letters: string[], alphabet: Alphabet): Target[] {
  const targets: Target[] = []
  letters.forEach((word, index) => {
    if (word === '') return
    if (targets.length > 0) targets.push({ classes: [alphabet.bar], word: -1 })
    for (const letter of word) targets.push({ classes: alphabet.classesOf.get(letter)!, word: index })
  })
  return targets
}

/** Frames of a word, the last one excluded, and how well its letters match. */
interface Place {
  first: number
  last: number
  acoustic: number
}

function places(targets: Target[], path: Int32Array, { logProbs, classes }: Sounds): Map<number, Place> {
  const found = new Map<number, Place>()
  const letters = new Map<number, number>()
  for (let frame = 0; frame < path.length; ) {
    const target = path[frame]!
    let end = frame + 1
    while (end < path.length && path[end] === target) end += 1
    const word = target < 0 ? -1 : targets[target]!.word
    if (word >= 0) {
      let lost = 0
      for (let at = frame; at < end; at += 1) {
        const row = logProbs.subarray(at * classes, (at + 1) * classes)
        lost += Math.max(...targets[target]!.classes.map((index) => row[index]!)) - row.reduce((a, b) => Math.max(a, b))
      }
      const place = found.get(word) ?? { first: frame, last: end, acoustic: 0 }
      const count = letters.get(word) ?? 0
      const acoustic = (place.acoustic * count + lost / (end - frame)) / (count + 1)
      found.set(word, { first: place.first, last: end, acoustic })
      letters.set(word, count + 1)
    }
    frame = end
  }
  return found
}

/**
 * Where each word is and how well it matches the sounds there. A word that cannot be judged
 * (no letters in it, or more text than sounds) keeps the times of the context model and a perfect match.
 */
export function layWords(words: ContextWord[], sounds: Sounds, alphabet: Alphabet): HeardWord[] {
  const letters = words.map(({ word }) => [...lettersOf(word)].filter((letter) => alphabet.classesOf.has(letter)).join(''))
  const targets = targetsOf(letters, alphabet)
  const path = targets.length > 0 ? align(targets, sounds, alphabet.blank) : null
  const placed = path ? places(targets, path, sounds) : new Map<number, Place>()

  const laid = words.map(({ word, start, end, confidence }, index): HeardWord => {
    const place = placed.get(index)
    return {
      word,
      start: place ? place.first * FRAME : start,
      end: place ? place.last * FRAME : end,
      acoustic: place?.acoustic ?? 0,
      confidence,
      heard: '',
    }
  })

  for (const { character, frame } of signs(sounds, alphabet)) {
    if (!/\p{L}/u.test(character)) continue
    let closest: HeardWord | undefined
    let distance = NEAR
    laid.forEach((word, index) => {
      if (letters[index] === '') return
      const away = Math.max(word.start / FRAME - frame, frame + 1 - word.end / FRAME, 0)
      if (away < distance - 1e-6) [closest, distance] = [word, away]
    })
    if (closest) closest.heard += character
  }
  return laid
}
