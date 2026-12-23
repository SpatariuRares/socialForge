/** Lower case, without accents and punctuation: how words are compared everywhere in the take. */
export const plain = (text: string): string =>
  text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export const plainWords = (text: string): string[] => plain(text).split(' ').filter(Boolean)

/** The same as one run of letters: "Tik Tok" and "TikTok" are the same word. */
export const joined = (text: string): string => plain(text).replaceAll(' ', '')

/** Without the punctuation around it, as a word is shown to the author. */
export const bare = (word: string): string => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

/**
 * How alike two words are, 0 to 1: twice the letters of their matching blocks
 * over all their letters (Ratcliff and Obershelp), the measure the first
 * thresholds were taken with.
 */
export function similarity(a: string, b: string): number {
  return a.length + b.length === 0 ? 1 : (2 * matching(a, b)) / (a.length + b.length)
}

function matching(a: string, b: string): number {
  let [size, atA, atB] = [0, 0, 0]
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      let n = 0
      while (i + n < a.length && a[i + n] === b[j + n]) n++
      if (n > size) [size, atA, atB] = [n, i, j]
    }
  }
  if (size === 0) return 0
  return size + matching(a.slice(0, atA), b.slice(0, atB)) + matching(a.slice(atA + size), b.slice(atB + size))
}

/** What the author says between two attempts, or a sound: it is neither judged nor repeated. */
const ASIDES = new Set((
  'uh uhm um eh ehm em mm mmm mhm hm hmm ah oh yeah boh beh mah ok okay okei allora ecco vabbe no sì '
  + 'anzi scusa scusate aspetta aspe aspettate fermo stop '
  + 'riprendiamo riprendo ricominciamo ricomincio rifacciamo ripeto ripetiamo riproviamo'
).split(' '))
const PAIRS = new Set(['da capo', 'un attimo', 'un secondo'])
/** Asides only when nothing else is said: "perfetto" may open a phrase, and "si" is a pronoun ("si chiama"). */
const ALONE = new Set('si perfetto va bene benissimo esatto grazie bravo wow dai via cavolo mannaggia'.split(' '))

/** How many of these written words, from the first, are asides. */
export function asides(words: string[]): number {
  const isAside = (word: string) => plain(word) === '' || ASIDES.has(plain(word)) || ASIDES.has(bare(word).toLowerCase())
  let i = 0
  while (i < words.length) {
    if (isAside(words[i]!)) i++
    else if (PAIRS.has(plain(words.slice(i, i + 2).join(' ')))) i += 2
    else break
  }
  return words.slice(i).every((word) => isAside(word) || ALONE.has(plain(word))) ? words.length : i
}
