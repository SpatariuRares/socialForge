/** A model in its own process, seen from the prompter: questions in, answers out, one restart. */

import { Problem } from '../problem.ts'

export type ToModel = { id: number; samples: Float32Array }

export type FromModel =
  | { type: 'ready' }
  /** The model could not be loaded: the process ends. */
  | { type: 'broken'; reason: string }
  | { type: 'answer'; id: number; answer: unknown }
  | { type: 'failed'; id: number; reason: string }

/** What is used of a ChildProcess. */
export interface ModelProcess {
  send(message: ToModel): unknown
  kill(): unknown
  on(event: 'message', listener: (message: FromModel) => void): unknown
  on(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
}

export interface Model<Answer> {
  /** Null when the model could not answer; the reason has gone to `report`. */
  ask(samples: Float32Array): Promise<Answer | null>
  readonly busy: boolean
  close(): Promise<void>
}

/** For the page, when a phrase was not judged. */
export const UNREAD = 'Una frase non è stata controllata: se è importante, ripetila.'

/** Resolves once the model is loaded. */
export function startModel<Answer>(name: string, fork: () => ModelProcess, report: (problem: Problem) => void): Promise<Model<Answer>> {
  const open = new Map<number, { samples: Float32Array; answer(answer: Answer | null): void }>()
  let asked = 0
  let restarted = false
  let ready = false
  let closing = false
  /** Null once the model has stopped for good. */
  let current: ModelProcess | null = null
  let ended = () => {}
  const end = new Promise<void>((resolve) => (ended = resolve))

  const settle = (id: number, answer: Answer | null) => {
    open.get(id)?.answer(answer)
    open.delete(id)
  }

  const stop = () => {
    current = null
    for (const id of [...open.keys()]) settle(id, null)
    ended()
  }

  return new Promise((loaded, failed) => {
    const start = () => {
      const child = fork()
      let reason: string | undefined
      let gone = false
      current = child

      const leave = (how: string) => {
        if (gone) return
        gone = true
        if (closing) return stop()
        const why = (reason ?? how).replace(/\.$/, '')
        if (!ready) {
          stop()
          return failed(new Problem(
            `The ${name} model did not start: ${why}.`,
            'Uno dei due modelli che ascoltano non parte. Riavvia il prompter: se succede ancora, il motivo è nel terminale.',
          ))
        }
        if (restarted) {
          report(new Problem(
            `The ${name} model stopped again: ${why}. Start the prompter again.`,
            'L’ascolto si è fermato e non riparte: chiudi la ripresa e riavvia il prompter dal terminale.',
          ))
          return stop()
        }
        restarted = true
        report(new Problem(
          `The ${name} model stopped: ${why}. It is starting again.`,
          'L’ascolto si è interrotto e sta ripartendo: aspetta qualche secondo prima di continuare.',
        ))
        start()
      }

      child.on('message', (message) => {
        if (message.type === 'broken') reason = message.reason
        else if (message.type === 'answer') settle(message.id, message.answer as Answer)
        else if (message.type === 'failed') {
          report(new Problem(`The ${name} model could not read a phrase: ${message.reason}.`, UNREAD))
          settle(message.id, null)
        } else if (!ready) {
          ready = true
          loaded({
            ask(samples) {
              if (!current || closing) return Promise.resolve(null)
              const id = (asked += 1)
              const { promise, resolve } = Promise.withResolvers<Answer | null>()
              open.set(id, { samples, answer: resolve })
              current.send({ id, samples })
              return promise
            },
            get busy() {
              return open.size > 0
            },
            async close() {
              closing = true
              current?.kill()
              if (current) await end
            },
          })
        }
      })
      child.on('exit', (code, signal) => leave(signal ?? `exit code ${code}`))
      child.on('error', (error) => {
        // Also raised by a message to a process that has just died: its exit follows, and `leave` runs once.
        child.kill()
        leave(error.message)
      })
      // After a restart: the new process reads them as soon as it has loaded.
      for (const [id, { samples }] of open) child.send({ id, samples })
    }
    start()
  })
}
