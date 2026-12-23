/** One take: the microphone goes to the listener, what it hears to the take, the answers to the page and the disk. */
import { type Draft, type Heard, SAMPLE_RATE, type TakeEvent, type ToPage } from '../types.ts'
import type { ScreenParts, SessionStore } from './parts.ts'

export interface Recording {
  feed(samples: Float32Array): void
  /** Ends the take. Resolves once it is on disk and the page has the list, before the director reads it. */
  end(options?: { director: boolean }): Promise<void>
}

export async function startRecording(
  parts: ScreenParts,
  { draft, director, onEnd }: {
    draft: Draft | null
    director: boolean
    /** The take is ending, from the page or from the author's voice. */
    onEnd(finished: Promise<void>): void
  },
  say: (message: ToPage) => void,
): Promise<Recording> {
  const take = parts.createTake()
  const phrases: Heard[] = []
  const failures = new Set<string>()
  let store: SessionStore | null = null
  let written: Promise<void> = Promise.resolve()
  let ending: Promise<void> | null = null
  let fed = 0

  /** Writes in order. The same failure is shown once: the audio alone would repeat it ten times a second. */
  function write(job: (store: SessionStore) => Promise<void> | void): Promise<void> {
    written = written.then(async () => {
      if (!store) return
      try {
        await job(store)
      } catch (error) {
        const message = `Non riesco a salvare: ${reason(error)}`
        if (failures.has(message)) return
        failures.add(message)
        say({ type: 'error', message })
      }
    })
    return written
  }

  function answer(events: TakeEvent[]): void {
    for (const event of events) {
      if (event.type === 'ended') {
        void end()
        continue
      }
      if (event.type === 'moment') void write((store) => store.save(event.moment))
      say(event)
    }
  }

  function end(options = { director }): Promise<void> {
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
    await write((store) => store.close())
    say({ type: 'finished', moments: take.moments() })
    if (options.director) void direct()
  }

  async function direct(): Promise<void> {
    if (!parts.director) return
    const { agent } = parts.director
    say({ type: 'directing', agent })
    try {
      const answer = await parts.director.direct({ draft, phrases, moments: take.moments() })
      await write((store) => store.saveDirector(answer))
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
    if (draft) store = await parts.openSession(draft, new Date())
  } catch (error) {
    await listener.close()
    throw error
  }

  return {
    feed(samples) {
      if (ending) return
      fed += samples.length
      void write((store) => store.audio(samples))
      listener.feed(samples)
      answer(take.tick(fed / SAMPLE_RATE))
    },
    end,
  }
}

export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
