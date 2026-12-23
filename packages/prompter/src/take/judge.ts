import { lettersOf } from '../engine/spelling.ts'
import type { Heard } from '../types.ts'
import type { TakeSettings } from './settings.ts'
import { asides, bare, joined, similarity } from './text.ts'

/** What the literal model writes for a cough or a breath is shorter than this. */
const SEVERAL_LETTERS = 4
/** Where the context model found no word at all it takes more: the literal one writes letters for noises too. */
const LETTERS_WITHOUT_WORDS = 8

const letters = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, '')
const readable = (said: string): boolean => letters(said) !== '' && !/[^\p{Script=Latin}\P{L}]/u.test(said)

/** The words of the phrase: the context model's, or the literal one's when those say nothing. */
export const textOf = (heard: Heard): string => (readable(heard.said) ? heard.said : heard.heard).trim()

export type Verdict =
  /** No speech in it, or only an aside. */
  | { is: 'nothing' }
  | { is: 'ok' }
  | { is: 'not-ok'; words: string[] }

/** Whether the words of a phrase came out, from how far apart the two models are. */
export function createJudge(settings: TakeSettings): (heard: Heard) => Verdict {
  const known = new Set(settings.knownWords.map(joined))
  const longest = Math.max(0, ...[...known].map((entry) => entry.length))

  /** The places of the words that belong to a known one, which may span several. */
  function knownPlaces(words: string[]): Set<number> {
    const places = new Set<number>()
    words.forEach((word, from) => {
      // "l'OpenAI": the article is not part of the name.
      for (const first of [word, word.replace(/^.*['’]/, '')]) {
        let run = joined(first)
        for (let to = from; run.length <= longest; run += joined(words[to]!)) {
          if (known.has(run)) for (let i = from; i <= to; i++) places.add(i)
          if (++to >= words.length) break
        }
      }
    })
    return places
  }

  return (heard) => {
    if (!readable(heard.said)) {
      const enough = letters(heard.said) === '' ? LETTERS_WITHOUT_WORDS : SEVERAL_LETTERS
      return letters(heard.heard).length < enough ? { is: 'nothing' } : { is: 'not-ok', words: [] }
    }
    const said = heard.said.trim().split(/\s+/)
    if (asides(said) === said.length) return { is: 'nothing' }

    const written = heard.words.map(({ word }) => word)
    const exempt = knownPlaces(written)
    const first = asides(written)
    const doubtful = heard.words.filter(({ word, acoustic, confidence, heard: sounds }, i) => {
      // As the literal model writes them: "26.000" is "ventiseimila".
      const letters = joined(lettersOf(word))
      if (i < first || exempt.has(i) || letters.length <= 2) return false
      const badness = -acoustic
        + settings.unsure * (1 - (confidence ?? 1))
        + settings.unlike * (1 - similarity(letters, joined(sounds)))
      return badness >= settings.doubtfulFrom
    })
    return doubtful.length ? { is: 'not-ok', words: doubtful.map(({ word }) => bare(word)) } : { is: 'ok' }
  }
}
