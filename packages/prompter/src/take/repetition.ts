import { asides, plainWords, similarity } from './text.ts'

/** Words that any two phrases share: they count half, and never make a repetition alone. */
const COMMON = new Set((
  'a ad al allo alla ai agli alle all da dal dallo dalla dai dagli dalle dall di del dello della dei degli delle dell d '
  + 'in nel nello nella nei negli nelle nell su sul sullo sulla sui sugli sulle sull con per tra fra '
  + 'il lo la i gli le l un uno una e ed o od ma pero anche pure se che chi cui come dove quando quanto perche quindi poi '
  + 'non no si ci vi ne mi ti io tu te me lui lei noi voi loro mio mia tuo tua suo sua '
  + 'questo questa questi queste quest quello quella quelli quelle quell sta sto cosa cose qui qua li '
  + 'ho hai ha abbiamo avete hanno sono sei siamo siete era c ce sia essere avere fare fa fai faccio facciamo '
  + 'so sai sa puo puoi posso devi deve devo va vai bene piu molto tanto tutto tutta tutti tutte ora adesso ancora gia '
  + 'cosi proprio allora ok magari forse comunque insomma altro altra altri altre ogni qualsiasi'
).split(' '))
const weigh = (word: string): number => (COMMON.has(word) ? 0.5 : 1)
const weight = (words: string[]): number => words.reduce((sum, word) => sum + weigh(word), 0)

/** The words of a phrase as repetitions compare them, without "no, riprendiamo" and the like before it. */
export function repeatable(said: string): string[] {
  const written = said.split(/\s+/)
  return plainWords(written.slice(asides(written)).join(' '))
}

/** How much a phrase has to share, as a weight and as a part of the shorter of the two. */
interface Bar { shared: number; part: number }
const AGAIN: Bar = { shared: 2.5, part: 0.6 }
/** After a stumble a repetition is expected, and some of its words were heard wrong. */
const AFTER_STUMBLE: Bar = { shared: 2, part: 0.5 }
const SAME_START: Bar = { shared: 3, part: 0.8 }
const START_WORDS = 6
/** The author says it again with a few words more or less. */
const EXTRA_WORDS = 3

/**
 * Where `again` repeats a part of `first`: up to which of its words, or null
 * when it does not. `again` has to repeat from its own first words; it may
 * start anywhere in `first`, and may go on with something new.
 */
export function repeats(again: string[], first: string[], stumble: boolean): number | null {
  const bar = stumble ? AFTER_STUMBLE : AGAIN
  const start = again.slice(0, first.length + EXTRA_WORDS)
  let best = 0
  let until: number | null = null
  for (let from = 0; from < Math.max(1, first.length - 1); from++) {
    const part = first.slice(from, from + start.length + EXTRA_WORDS)
    const shared = sharedWeight(start, part, bar)
    if (shared > best) [best, until] = [shared, Math.min(first.length, from + start.length)]
  }
  if (until === null && sharedWeight(again.slice(0, START_WORDS), first.slice(0, START_WORDS), SAME_START)) return START_WORDS
  return until
}

/** The weight of the words the two have in common, in the same order; 0 when under the bar. */
function sharedWeight(a: string[], b: string[], bar: Bar): number {
  let above = new Array<number>(b.length + 1).fill(0)
  let own = false
  for (const word of a) {
    const row = [0]
    b.forEach((other, j) => {
      const same = alike(word, other)
      own ||= same && !COMMON.has(word)
      row.push(Math.max(above[j + 1]!, row[j]!, same ? above[j]! + weigh(word) : 0))
    })
    above = row
  }
  const shared = above.at(-1)!
  return own && shared >= bar.shared && shared >= bar.part * Math.min(weight(a), weight(b)) ? shared : 0
}

/** The models may write the same word in slightly different ways. */
const alike = (a: string, b: string): boolean =>
  a === b || (a.length > 3 && b.length > 3 && similarity(a, b) >= 0.75)
