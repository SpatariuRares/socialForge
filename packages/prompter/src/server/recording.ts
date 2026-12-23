/** One take: the microphone goes to the listener, what it hears to the take, the answers to the page and the disk. */
import { reason } from '../problem.ts'
import { type Draft, type Heard, SAMPLE_RATE, type SessionStore, type TakeEvent, type ToPage } from '../types.ts'
import { gapFinder } from './gaps.ts'
import type { ScreenParts } from './parts.ts'

/** After a gap longer than this the author is not recording any more. */
const LONGEST_GAP_S = 5 * 60

export interface Recording {
  feed(samples: Float32Array): void
  /** Ends the take. Resolves once it is on disk and the page has the list, before the director reads it. */
  end(options?: { director: boolean }): Promise<void>
}

export async function startRecording(
  parts: ScreenParts,
  { draft, director, clock, onEnd }: {
    draft: Draft | null
    director: boolean
    /** Seconds, from any moment. It goes on while the computer sleeps. */
    clock(): number
    /** The take is ending, from the page or from the author's voice. */
    onEnd(finished: Promise<void>): void
  },
  say: (message: ToPage) => void,
): Promise<Recording> {
  const take = parts.createTake()
  const phrases: Heard[] = []
  const failures = new Set<string>()
  let store: SessionStore | null = null
  let ending: Promise<void> | null = null
  let samplesHeard = 0
  /** A moment that could not be saved is tried again when the take ends. */
  let someUnsaved = false

  /** False when it cannot. The same failure is shown once: the audio alone would repeat it ten times a second. */
  function write(job: (store: SessionStore) => void): boolean {
    if (!store) return true
    try {
      job(store)
      return true
    } catch (error) {
      const message = `Non riesco a salvare: ${reason(error)}`
      if (!failures.has(message)) say({ type: 'error', message })
      failures.add(message)
      return false
    }
  }

  function answer(events: TakeEvent[]): void {
    for (const event of events) {
      if (event.type === 'ended') {
        void end()
        continue
      }
      if (event.type === 'moment' && !write((store) => store.save(event.moment))) someUnsaved = true
      say(event)
    }
  }

  function hear(samples: Float32Array): void {
    if (ending) return
    samplesHeard += samples.length
    write((store) => store.audio(samples))
    listener.feed(samples)
    answer(take.tick(samplesHeard / SAMPLE_RATE))
  }

  const microphone = gapFinder(clock, {
    hear,
    gap(seconds) {
      if (seconds > LONGEST_GAP_S) {
        say({ type: 'error', message: `Non ti ho sentito per più di ${LONGEST_GAP_S / 60} minuti: la ripresa è finita lì.` })
        void end()
        return
      }
      // The same silence for the disk and the listener, or every later time would be early.
      for (let left = Math.round(seconds * SAMPLE_RATE); left > 0; left -= SAMPLE_RATE) hear(new Float32Array(Math.min(left, SAMPLE_RATE)))
      say({ type: 'gap', seconds: Math.round(seconds) })
    },
  })

  function end(options = { director }): Promise<void> {
    if (!ending) microphone.release()
    // What was still held may have ended the take by itself.
    if (ending) return ending
    ending = finish(options)
    onEnd(ending)
    return ending
  }

  async function finish(options: { director: boolean }): Promise<void> {
    try {
      await listener.flush().finally(() => listener.close())
    } catch (error) {
      say({ type: 'error', message: `L’ascolto si è chiuso male: ${reason(error)}` })
    }
    const moments = take.moments()
    const unsaved = someUnsaved ? moments.filter((moment) => !write((store) => store.save(moment))).length : 0
    write((store) => store.close())
    say({ type: 'finished', moments, unsaved })
    if (options.director) void direct(moments)
  }

  async function direct(moments: ReturnType<typeof take.moments>): Promise<void> {
    if (!parts.director) return
    const { agent } = parts.director
    say({ type: 'directing', agent })
    try {
      const answer = await parts.director.direct({ draft, phrases, moments })
      write((store) => store.saveDirector(answer))
      say({ type: 'director', notes: answer.notes })
    } catch (error) {
      say({ type: 'error', message: `Il regista (${agent}) non ha risposto. I momenti della ripresa restano. ${reason(error)}` })
    }
  }

  const listener = await parts.createListener(
    {
      speaking: (speaking, at) => answer(take.speaking(speaking, at)),
      pace: (words, seconds, at) => answer(take.pace(words, seconds, at)),
      phrase(heard) {
        phrases.push(heard)
        answer(take.phrase(heard))
      },
      error: (message) => say({ type: 'error', message: `Problema nell’ascolto: ${message}` }),
    },
    (what, done, total) => say({ type: 'loading', what, done, total }),
  )
  try {
    if (draft) store = parts.openSession(draft, new Date())
  } catch (error) {
    await listener.close()
    throw error
  }

  return { feed: microphone.feed, end }
}
