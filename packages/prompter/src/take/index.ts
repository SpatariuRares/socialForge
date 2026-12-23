/**
 * What happens in a take: phrases and voice in, box, pace, moments and
 * reminder out. It reads no clock and no file; every time is the caller's.
 */

import type { Moment, Note, Span, Stumble } from '../../../../contracts/bloopers/bloopers.ts'
import type { Box, Heard, TakeEvent } from '../types.ts'
import { createJudge, textOf } from './judge.ts'
import { isClosing, splitNotes } from './notes.ts'
import { createPace } from './pace.ts'
import { repeatable, repeats } from './repetition.ts'
import { DEFAULT_SETTINGS, type TakeSettings } from './settings.ts'
import { asides, bare, plainWords } from './text.ts'

export { DEFAULT_SETTINGS, type TakeSettings } from './settings.ts'
export { KNOWN_WORDS } from './known-words.ts'

export interface Take {
  /** The author started or stopped speaking. */
  speaking(speaking: boolean, at: number): TakeEvent[]
  pace(words: number, seconds: number, at: number): TakeEvent[]
  phrase(heard: Heard): TakeEvent[]
  /** Called about once a second, for what depends on time alone. */
  tick(at: number): TakeEvent[]
  /** Every moment so far, in the order it was first seen. */
  moments(): Moment[]
}

/** How far the end of a phrase and the pause after it may be from each other, as the listener tells them. */
const SLACK_S = 0.5
/** A sound that brought no phrase after this long never will. */
const LOST_S = 8
/** How far back a repetition looks. */
const AGAIN_S = 60
/** The reminder waits for a pause this long, and for this much speech without a note. */
const PAUSE_S = 1
const UNNOTED_S = 60

/** A phrase already said, for the ones that may repeat it. */
interface Past {
  end: number
  words: string[]
  /** Its stumble, until a repetition closes it, and the first of its doubtful words. */
  open: { stumble: Stumble; word: string } | null
}

export function createTake(given: Partial<TakeSettings> = {}): Take {
  const settings = { ...DEFAULT_SETTINGS, ...given }
  const judge = createJudge(settings)
  const pace = createPace(settings)
  const moments: Moment[] = []
  let past: Past[] = []
  /** The last phrase that said something: what a note is about. */
  let last: Span | null = null

  let speaking = false
  let stoppedAt = -Infinity
  /** Until when the phrases have arrived. */
  let heardUntil = -Infinity
  let shown: Box = { state: 'idle' }
  /** The colour the box had, or goes back to. */
  let settled: Box = shown
  /** A verdict that is waiting for a pause, with the id of its stumble when it is NOT OK. */
  let waiting: { box: Box; stumble: number | null } | null = null

  let reminding = false
  /** Why to remind: a repetition, or the seconds of speech since the last note or reminder. */
  let repeatedSince = false
  let spokenSince = 0

  function show(box: Box): TakeEvent[] {
    if (box === shown || (box.state === 'speaking' && shown.state === 'speaking')) return []
    shown = box
    return [{ type: 'box', box }]
  }

  function settle(): TakeEvent[] {
    settled = waiting?.box ?? settled
    waiting = null
    return show(settled)
  }

  /** The verdict of the last phrase only shows at its own pause: never during, or before, a newer one. */
  const settleAtPause = () => (!speaking && heardUntil >= stoppedAt - SLACK_S ? settle() : [])

  /** A sound that brought no phrase leaves no colour: that of the phrase before is not its own. */
  function giveUp(): TakeEvent[] {
    settled = { state: 'idle' }
    return settle()
  }

  function save(moment: Moment): TakeEvent {
    moments[moment.id - 1] = moment
    return { type: 'moment', moment }
  }

  /** Whether a phrase that came out well says again one of the last minute, and the open stumbles it puts right. */
  function repeated(words: string[]): { again: boolean; fixed: Stumble[] } {
    let again = false
    const fixed: Stumble[] = []
    for (const old of past) {
      const until = repeats(words, old.words, old.open !== null)
      again ||= until !== null
      if (!old.open) continue
      const { stumble, word } = old.open
      const reached = until !== null
        ? words.includes(word) || old.words.indexOf(word) < until
        // Two or more short phrases said again in one: the later ones are not at its start.
        : again && repeats(old.words, words, true) !== null
      if (!reached) continue
      fixed.push(stumble)
      old.open = null
    }
    return { again, fixed }
  }

  const reminded = () => {
    repeatedSince = false
    spokenSince = 0
  }

  function remind(now: boolean): TakeEvent[] {
    if (now === reminding) return []
    reminding = now
    if (now) reminded()
    return [{ type: 'reminder', shown: now }]
  }

  function note(heard: Heard, verdict: Note['verdict']): TakeEvent {
    reminded()
    return save({
      id: moments.length + 1, kind: 'note', session: span(heard), clip: null, said: textOf(heard), verdict, about: last,
    })
  }

  function speech(heard: Heard): TakeEvent[] {
    const found = judge(heard)
    if (found.is === 'nothing') return []
    last = span(heard)
    spokenSince += heard.end - heard.start

    const said = textOf(heard)
    const words = repeatable(said)
    past = past.filter(({ end }) => heard.start - end <= AGAIN_S)
    const now: Past = { end: heard.end, words, open: null }
    const events: TakeEvent[] = []
    const id = moments.length + 1

    if (found.is === 'not-ok') {
      waiting = { box: { state: 'not-ok', words: found.words, from: opening(said) }, stumble: id }
      const stumble: Stumble = {
        id, kind: 'stumble', session: span(heard), clip: null, said, heard: heard.heard.trim(), words: found.words,
      }
      now.open = { stumble, word: plainWords(found.words[0] ?? '')[0] ?? '' }
      events.push(save(stumble))
    } else {
      const { again, fixed } = repeated(words)
      if (again) events.push(save({ id, kind: 'repetition', session: span(heard), clip: null, said }))
      repeatedSince ||= again
      for (const stumble of fixed) events.push(save({ ...stumble, repeated_by: id }))
      // A NOT OK the author has not seen yet is only covered by the phrase that puts it right.
      const unseen = waiting?.stumble ?? null
      if (unseen === null || fixed.some((stumble) => stumble.id === unseen)) waiting = { box: { state: 'ok' }, stumble: null }
    }
    past.push(now)
    return events
  }

  return {
    speaking(now, at) {
      speaking = now
      if (now) return [...show({ state: 'speaking' }), ...remind(false)]
      stoppedAt = at
      return settleAtPause()
    },
    pace,
    phrase(heard) {
      const closing = isClosing(heard)
      if (closing) reminded()
      const events = closing ? [] : splitNotes(heard).flatMap((part) =>
        part.note ? [note(part.heard, part.note.verdict)] : speech(part.heard))
      heardUntil = Math.max(heardUntil, heard.end)
      events.push(...settleAtPause())
      if (closing) events.push({ type: 'ended' })
      return events
    },
    tick(at) {
      if (speaking) return []
      const silence = at - stoppedAt
      return [
        ...(shown.state === 'speaking' && silence > LOST_S ? giveUp() : []),
        ...(silence >= PAUSE_S && (repeatedSince || spokenSince >= UNNOTED_S) ? remind(true) : []),
      ]
    },
    moments: () => [...moments],
  }
}

const span = ({ start, end }: Heard): Span => [hundredths(start), hundredths(end)]
const hundredths = (seconds: number): number => Math.round(seconds * 100) / 100

/** The words to start again from: the first four, after the likes of "no, riprendiamo". */
function opening(said: string): string {
  const words = said.split(/\s+/)
  const first = asides(words)
  return bare(words.slice(first, first + 4).join(' '))
}
