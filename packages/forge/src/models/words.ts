/**
 * The spoken words of a montage, on the cut timeline: `<post>/words.json`, a list of
 * `{"word", "start", "end"}` in seconds, in order. The skill writes it with its Transcription
 * Provider and the author corrects it; the Engine never transcribes. From it come the word refs
 * of copy.json (`"<word>"`, its first occurrence, or `"<word>#<n>"`, the n-th), the caption
 * groups of the reel and the timings.json of the Voiceover (one block, with its words).
 *
 * Ported from ReelForge's reelforge/words.py (develop after v0.16.0).
 */

import { py, pyjson, pypath } from '../project/index.ts'
import { general, round } from '../util/pyformat.ts'

export const FILE = 'words.json'
/** A caption group: at most this many words or characters (spaces included; a longer single word
 * stays alone), and it closes after a word that ends with punctuation or before a silence longer
 * than GAP seconds. */
export const GROUP_WORDS = 3
export const GROUP_CHARS = 15
export const GAP = 0.7
/** A group shows from a moment before its first word until the next group, at most this long
 * after its last word. */
export const LEAD = 0.04
export const HOLD = 0.6

/** words.json missing or malformed, or a word ref that matches no word: one line. */
export class WordsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WordsError'
  }
}

/** A spoken word and when it starts and ends, in seconds of the cut timeline. */
export interface Word {
  text: string
  start: number
  end: number
}

/** The words shown together in a caption, from `start` to `end` (seconds of the reel). */
export interface CaptionGroup {
  start: number
  end: number
  words: Word[]
}

export const word = (text: string, start: number, end: number): Word => ({ text, start, end })

const seconds = (value: py.Py | undefined): value is number | bigint => py.isNumber(value) && value >= 0

/** The words of words.json in `postFolder`; WordsError if it is missing, not JSON, not a list of
 * words with a text and their start and end in seconds, or not in order. */
export function load(postFolder: string): Word[] {
  const path = pypath.join(postFolder, FILE)
  if (!pypath.isFile(path)) throw new WordsError(`${path} is missing: the words of the cut timeline, from the skill`)
  let found: py.Py
  try {
    found = pyjson.loads(pypath.readText(path))
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new WordsError(`${path}: not JSON (${error.message})`)
    throw error
  }
  if (!py.isList(found) || !found.length) throw new WordsError(`${path}: not a list of words [{"word", "start", "end"}]`)
  const words: Word[] = []
  for (const [index, item] of found.entries()) {
    const n = index + 1
    const text = py.isDict(item) ? item.get('word') : undefined
    const start = py.isDict(item) ? item.get('start') : undefined
    const end = py.isDict(item) ? item.get('end') : undefined
    if (typeof text !== 'string' || !py.strip(text)) throw new WordsError(`${path}: word ${n} has no text («word»)`)
    if (!seconds(start) || !seconds(end)) throw new WordsError(`${path}: word ${n} (${text}) without start and end in seconds`)
    if (end < start) throw new WordsError(`${path}: word ${n} (${text}) ends before it starts`)
    if (words.length && Number(start) < words[words.length - 1]!.start) {
      throw new WordsError(`${path}: word ${n} (${text}) starts at ${general(Number(start))}, before word ${n - 1}: the words go in order`)
    }
    words.push(word(py.strip(text), Number(start), Number(end)))
  }
  return words
}

const PUNCTUATION = /^\p{P}$/u

/** A word as a ref matches it: lower case, without the punctuation around it. */
export function bare(text: string): string {
  const chars = [...text]
  let start = 0
  let end = chars.length
  while (start < end && PUNCTUATION.test(chars[start]!)) start++
  while (end > start && PUNCTUATION.test(chars[end - 1]!)) end--
  return chars.slice(start, end).join('').toLowerCase()
}

/** The word a ref names: `"<word>"`, its first occurrence, or `"<word>#<n>"`, the n-th (from 1),
 * matched case-insensitively without punctuation; WordsError if none. */
export function ref(words: readonly Word[], name: string): Word {
  const at = name.lastIndexOf('#')
  let text = at < 0 ? '' : name.slice(0, at)
  let count = at < 0 ? '' : name.slice(at + 1)
  if (at < 0 || !/^[0-9]+$/.test(count) || Number(count) < 1) [text, count] = [name, '1']
  const wanted = bare(text)
  const n = Number(count)
  const found = words.filter((spoken) => bare(spoken.text) === wanted)
  if (!wanted || found.length < n) {
    const times = `${found.length} time${found.length !== 1 ? 's' : ''}`
    throw new WordsError(`the word ref «${name}» matches no word of words.json (${times})`)
  }
  return found[n - 1]!
}

/** The caption groups of `words`: up to GROUP_WORDS words or GROUP_CHARS characters, closing
 * after punctuation or before a silence over GAP. Each shows LEAD before its first word until the
 * next group, at most HOLD after its last word; the last until `seconds`, the end of the reel, if
 * given. */
export function groups(words: readonly Word[], seconds: number | null = null): CaptionGroup[] {
  const grouped: Word[][] = []
  let current: Word[] = []
  for (const [n, spoken] of words.entries()) {
    const text = [...current, spoken].map((w) => w.text).join(' ')
    if (current.length && [...text].length > GROUP_CHARS) {
      grouped.push(current)
      current = []
    }
    current.push(spoken)
    const following = n + 1 < words.length ? words[n + 1]! : null
    const chars = [...spoken.text]
    const punctuated = PUNCTUATION.test(chars[chars.length - 1]!)
    const silent = following !== null && following.start - spoken.end > GAP
    if (current.length >= GROUP_WORDS || punctuated || silent) {
      grouped.push(current)
      current = []
    }
  }
  if (current.length) grouped.push(current)
  return grouped.map((group, n) => {
    const start = Math.max(0.0, round(group[0]!.start - LEAD, 2))
    let end = round(group[group.length - 1]!.end + HOLD, 2)
    if (n + 1 < grouped.length) end = Math.min(end, round(grouped[n + 1]![0]!.start - LEAD, 2))
    else if (seconds !== null) end = Math.max(round(seconds, 2), start)
    return { start, end, words: group }
  })
}

/** The timings.json of the Voiceover of a montage: one block from the start, with its words. */
export function timings(words: readonly Word[]): py.PyDict[] {
  const spoken = words.map((w) => new Map<string, py.Py>([['word', w.text], ['start', w.start], ['end', w.end]]))
  return [new Map<string, py.Py>([['start', 0n], ['end', words.length ? words[words.length - 1]!.end : 0n], ['words', spoken]])]
}
