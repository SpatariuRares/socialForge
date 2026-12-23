/**
 * What the author says about the take, told apart from the take: "questa è
 * andata bene", "sta parte qui, tenila". The verbs are common ones ("elimina i
 * semi"), so what makes a note is what they are said of: this, this part,
 * the last phrase; or nothing else being said.
 */

import type { Note } from '../../../../contracts/bloopers/bloopers.ts'
import type { Heard } from '../types.ts'
import { textOf } from './judge.ts'
import { asides, joined, plain, plainWords } from './text.ts'

const any = (words: string): string => `(?:${words.trim().split(/\s+/).join('|')})`

const PART = any('parte pezzo pezzetto frase ripresa scena clip versione take registrazione presa')
const EDGE = any('inizio fine finale')
const WHICH = any('prima primo ultima ultimo seconda secondo intera intero')
const HERE = any('qui qua li')
/** What a note is about: "questa", "sta parte qui", "quest'ultima", "la prima parte", "l'inizio". */
const THIS = `${any('questa questo quest sta sto st quella quello quell')}(?: ${HERE})?(?: ${WHICH})?`
  + `(?: (?:${PART}|${EDGE}|${any('cosa roba volta')}))?(?: ${HERE})?(?: di prima)?`
const ABOUT = `(?:${THIS}|(?:la|il|l) ${WHICH} ${PART}|l ultim[ao]|(?:la|il|l) ${EDGE}|(?:la|il) ${PART} di prima)`
/** "questa parte sulle vacanze", "questo pezzo dove parlo di mare" */
const TOPIC = `${any('questa sta quella questo sto quel')} ${PART}(?: \\w+){1,6}?`

const IT = any('la lo le li')
/** "tieni teniamo tengo tenere", then the forms that take a pronoun at the end: "tienila", "tenerla". */
const KEEP = any('tieni teniamo tengo tenere tenete mantieni')
const KEEP_IT = `(?:tieni|teni|teniamo|tener|tenete)${IT}`
const DROP = any(
  'taglia tagliamo taglio tagliare elimina eliminiamo elimino eliminare cancella cancelliamo cancello cancellare '
  + 'butta buttiamo butto buttare togli togliamo tolgo togliere leva leviamo levo levare scarta scartiamo scarto scartare '
  + 'rimuovi rimuoviamo rimuovo rimuovere rifai rifacciamo rifaccio rifare',
)
/** "questa la elimini": only with the pronoun, or it is an instruction to the audience. */
const DROP_TOO = `(?:${DROP}|${any('tagli elimini cancelli butti levi scarti')})`
const DROP_IT = `${any(
  'taglia tagliamo tagliar elimina eliminiamo eliminar cancella cancelliamo cancellar butta buttiamo buttar '
  + 'togli togliamo toglier leva leviamo levar scarta scartiamo scartar rimuovi rimuoviamo rimuover rifacciamo rifar rifal',
)}${IT}`
const WANT = any('voglio vorrei possiamo posso puoi devi dobbiamo devo')

const HOW = any('molto proprio davvero abbastanza tanto un po gia')
const DONE = `${any('andata andato venuta venuto uscita uscito')}(?: ${HOW})*`
const TO_BE = `(?:${any('mi ci m')} )?(?:${any('e era')} )?(?:gia )?`

/** The author is not sure: the words are saved, without a verdict. */
const DOUBT = `(?:${[
  'non (?:lo )?so(?: se)?', '(?:poi )?vediamo(?: se)?', 'non sono sicur[oa](?: che| se)?', 'decidi tu', any('forse magari boh'),
].join('|')})`

type Said = NonNullable<Note['verdict']> | 'unclear'
interface Expression {
  /** Its group `non` turns the meaning over. */
  pattern: RegExp
  says: Said
  /** A note only when nothing else is said in the phrase, or beside another expression. */
  alone?: true
}

const GOOD = any('bene benissimo meglio')
const BAD = any('male malissimo peggio')
const FINE = any('meglio bene benissimo buona buono perfetta perfetto ottima ottimo ok')

const EXPRESSIONS: Expression[] = [
  ...either((how) => `(?:${ABOUT}|${TOPIC}) NON${TO_BE}${DONE} ${how}`, GOOD, BAD),
  ...either((verb) => `NON${verb} ${ABOUT}`, KEEP, DROP),
  ...either((verb) => `NON${verb} ${ABOUT}`, KEEP_IT, DROP_IT),
  ...either((verb) => `(?:${ABOUT}|${TOPIC}) NON${IT} (?:${WANT} )?${verb}`, KEEP, DROP_TOO),
  ...either((verb) => `(?:${ABOUT}|${TOPIC}) NON(?:${WANT} )?${verb}`, KEEP_IT, DROP_IT),
  ...either((verb) => `(?:${ABOUT}|${TOPIC}) NON(?:e )?da ${verb}`, KEEP, DROP),
  expression(`${any('che cosa')} (?:ne )?${any('facciamo faccio')} ${any('a con di')} ${ABOUT}`, 'unclear'),
  expression(`${ABOUT} (?:${TO_BE}${DONE} )?(?:cosi cosi|insomma)`, 'unclear'),
  ...[
    ...either((how) => `NON${TO_BE}${DONE} ${how}`, GOOD, BAD),
    ...either((verb) => `NON${verb}`, KEEP_IT, DROP_IT),
    ...either((verb) => `NON${IT} (?:${WANT} )?${verb}`, KEEP, DROP_TOO),
    ...either((verb) => `NON(?:e )?da ${verb}`, KEEP, DROP),
    expression(`(?:${ABOUT}|cosi) NON(?:mi )?${any('va e era')}(?: ${HOW})* ${FINE}`, 'keep'),
    expression(`(?:${ABOUT}|cosi) NONmi ${any('piace convince')}(?: ${HOW})*`, 'keep'),
    expression(`${any('buona bella perfetta ottima')} ${ABOUT}`, 'keep'),
    expression('buona la prima', 'keep'),
    ...either((answer) => `${ABOUT} ${answer}`, 'si', 'no'),
    ...either((verb) => `${verb} ${any('la il')} ${WHICH}`, KEEP, DROP),
    ...either((verb) => verb, 'tieni', any('taglia elimina cancella')),
    expression(`${ABOUT} fa(?:ceva)? schifo`, 'drop'),
    expression(`NON${any('usa usiamo uso salva salviamo salvo lascia lasciamo lascio')} ${ABOUT}`, 'keep'),
    expression(`NON${any('usa usiamo salva salviamo lascia lasciamo')}${IT}`, 'keep'),
    expression(`${ABOUT} ${DOUBT}`, 'unclear'),
  ].map((one) => ({ ...one, alone: true as const })),
]

function expression(source: string, says: Said): Expression {
  return { pattern: sticky(source.replaceAll('NON', '(?<non>non )?')), says }
}
function either(source: (words: string) => string, keep: string, drop: string): Expression[] {
  return [expression(source(keep), 'keep'), expression(source(drop), 'drop')]
}
/** Matches whole words, from the place it is sent to. */
function sticky(source: string): RegExp {
  return new RegExp(`(?:${source})(?= |$)`, 'y')
}

const DOUBTS = sticky(DOUBT)
/** Said around a note without changing it. */
const AROUND = sticky([
  'secondo me', 'per me', 'mi sa(?: che)?', '(?:direi|penso|credo)(?: che)?', 'per favore', 'da capo', 'di nuovo',
  'un altra volta', '(?:dal|nel|per il) (?:video|montaggio)', 'dalla registrazione',
  'ho sbagliato', 'mi sono (?:impappinat|confus|sbagliat)[oa]', 'andiamo avanti', '(?:passiamo|andiamo) alla prossima',
  any(
    'ok okay si no anzi fermo stop cosi allora ecco dai eh beh mah claude codex guarda senti perfetto bene via pure grazie e quindi '
    + 'assolutamente sicuramente davvero proprio subito tutta tutto intera ancora poi dopo adesso ora uguale qui qua',
  ),
].join('|'))
const REASON = new Set(['che', 'perche', 'siccome'])
const EXCEPTION = new Set(['ma', 'pero', 'tranne'])
/** After these the words belong to a sentence of the take: "se questa è andata bene…". */
const SUBORDINATE = new Set('se quando che chi come dove cui mentre appena finche'.split(' '))
/** Fewer words than this beside a note belong to the note. */
const PHRASE_WORDS = 3

interface Token {
  text: string
  /** Which written word it comes from: "l'ultima" gives two tokens. */
  written: number
  /** Where it starts in the plain text. */
  at: number
  /** The punctuation before it. */
  pause: 'none' | 'comma' | 'stop'
}

function tokensOf(written: string[]): Token[] {
  const tokens: Token[] = []
  let at = 0
  let pause: Token['pause'] = 'stop'
  written.forEach((word, i) => {
    for (const text of plainWords(word)) {
      tokens.push({ text, written: i, at, pause })
      at += text.length + 1
      pause = 'none'
    }
    if (/[.!?…]\P{L}*$/u.test(word)) pause = 'stop'
    else if (/[,;:]$/.test(word) && pause === 'none') pause = 'comma'
  })
  return tokens
}

interface Found {
  /** The written words of the note: from one, up to another. */
  from: number
  to: number
  verdict: Note['verdict']
}

/** The first note among the words of a phrase. */
function find(written: string[]): Found | null {
  const tokens = tokensOf(written)
  const text = tokens.map((token) => token.text).join(' ')

  /** Up to which token a pattern goes from this one. */
  function reach(pattern: RegExp, from: number): { to: number; non: boolean } | null {
    pattern.lastIndex = tokens[from]!.at
    const match = pattern.exec(text)
    if (!match) return null
    const next = tokens.findIndex((token) => token.at >= pattern.lastIndex)
    return { to: next < 0 ? tokens.length : next, non: match.groups?.non !== undefined }
  }

  /** The expressions that follow each other from a token, with the words around them, up to the last pause among them. */
  function chain(from: number): { to: number; verdict: Note['verdict']; strong: boolean } | null {
    const said = new Set<Said>()
    let expressed = false
    let strong = false
    let ends: ReturnType<typeof chain> = null
    let to = from
    while (to < tokens.length) {
      const word = tokens[to]!.text
      const longest = EXPRESSIONS
        .flatMap(({ pattern, says, alone }) => {
          const found = reach(pattern, to)
          return found ? [{ ...found, says, alone: alone ?? false }] : []
        })
        .sort((a, b) => b.to - a.to || Number(a.alone) - Number(b.alone))[0]
      if (longest) {
        said.add(longest.non ? opposite(longest.says) : longest.says)
        expressed = true
        strong ||= !longest.alone
        to = longest.to
      } else {
        const doubt = reach(DOUBTS, to)
        const around = doubt ?? reach(AROUND, to)
        if (around) to = around.to
        else if (expressed && EXCEPTION.has(word) && to + 1 < tokens.length && chain(to + 1)) to++
        else if (expressed && (EXCEPTION.has(word) || REASON.has(word))) {
          do to++; while (to < tokens.length && tokens[to]!.pause !== 'stop')
        } else break
        if (doubt || EXCEPTION.has(word) && tokens[to]?.pause !== 'none') said.add('unclear')
      }
      if (expressed && (to === tokens.length || tokens[to]!.pause !== 'none')) {
        const asked = written[tokens[to - 1]!.written]!.includes('?')
        const [only] = said
        ends = { to, strong, verdict: said.size > 1 || asked || only === 'unclear' ? null : only! }
      }
    }
    return ends
  }

  for (let from = 0; from < tokens.length; from++) {
    const found = chain(from)
    if (!found) continue
    const { to, strong, verdict } = found
    const note = { from: tokens[from]!.written, to: tokens[to]?.written ?? written.length, verdict }
    if (from === 0 && (strong || to === tokens.length)) return note
    if (!strong || from === 0) continue
    // Inside a sentence it has to close it, and not depend on what comes before.
    const sentence = tokens.findLastIndex((token, i) => i <= from && token.pause === 'stop')
    const [before, after] = [tokens[from]!.pause, tokens[to]?.pause ?? 'stop']
    if (before === 'none' && to < tokens.length || before === 'comma' && after === 'comma') continue
    if (sentence < from && (SUBORDINATE.has(tokens[from - 1]!.text) || SUBORDINATE.has(tokens[sentence]!.text))) continue
    return note
  }
  return null
}

const opposite = (says: Said): Said => (says === 'keep' ? 'drop' : says === 'drop' ? 'keep' : says)

export interface Part {
  heard: Heard
  /** Null when it is speech; otherwise the note and what it says. */
  note: { verdict: Note['verdict'] } | null
}

/** A phrase taken apart: the speech, and the notes about it that came without a pause. */
export function splitNotes(heard: Heard): Part[] {
  const written = textOf(heard).split(/\s+/)
  const places = placesOf(heard.words.map(({ word }) => word), written)

  function part(from: number, to: number): Heard {
    if (from === 0 && to === written.length) return heard
    const words = heard.words.filter((_, i) => places[i]! >= from && places[i]! < to)
    const even = (heard.end - heard.start) / written.length
    return {
      start: from === 0 ? heard.start : words[0]?.start ?? heard.start + from * even,
      end: to === written.length ? heard.end : words.at(-1)?.end ?? heard.start + to * even,
      said: written.slice(from, to).join(' ').replace(/[,;:]$/, ''),
      heard: words.map((word) => word.heard).join(' '),
      words,
    }
  }

  const parts: Part[] = []
  let done = 0
  while (done < written.length) {
    const found = find(written.slice(done))
    if (!found) break
    const { verdict } = found
    const long = (words: string[]) => words.length - asides(words) >= PHRASE_WORDS
    const from = long(written.slice(done, done + found.from)) ? done + found.from : done
    const to = long(written.slice(done + found.to)) ? done + found.to : written.length
    if (from > done) parts.push({ heard: part(done, from), note: null })
    parts.push({ heard: part(from, to), note: { verdict } })
    done = to
  }
  if (done < written.length) parts.push({ heard: part(done, written.length), note: null })
  return parts
}

/** Which written word each heard one is: the engine may leave out, or split, some of them. */
function placesOf(words: string[], written: string[]): number[] {
  let next = 0
  return words.map((word) => {
    const ahead = written.slice(next, next + 4).findIndex((other) => plain(other) === plain(word))
    const place = Math.min(next + Math.max(ahead, 0), written.length - 1)
    if (ahead >= 0 || words.length === written.length) next = place + 1
    return place
  })
}

/** "Ok, finito", as either model writes it, and nothing else. */
export const isClosing = ({ said, heard }: Heard): boolean => [said, heard].some((text) =>
  /^(?:ok|okay|okey|okk?ei|oc+h?ei|oke)(?:allora)?(?:ho|o|abbiamo)?finito(?:ok|okay)?$/.test(joined(text)))
