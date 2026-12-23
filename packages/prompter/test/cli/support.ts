/** The command line with an invented speech engine: the test says what it hears. */
import { onTestFinished, vi } from 'vitest'
import { main, type Io } from '../../src/cli.ts'
import type { Progress } from '../../src/engine/models.ts'
import type { Engine } from '../../src/listening.ts'
import type { Heard, ListenerEvents } from '../../src/types.ts'
import { openPage } from '../server/fakes.ts'
import { folder } from '../store/support.ts'

/** Each phrase is delivered as soon as its end has been fed, or by the flush. */
export function fakeEngine(changes: Partial<Engine> = {}) {
  const log = { fed: 0, closed: 0, events: null as ListenerEvents | null }
  const phrases: Heard[] = []
  const engine: Engine = {
    unsupported: null,
    models: async () => ({}) as never,
    async listen(_, events) {
      log.events = events
      const ahead = [...phrases]
      let seconds = 0
      const deliver = (until: number) => {
        while (ahead[0] && ahead[0].end <= until) {
          const phrase = ahead.shift()!
          events.speaking(true, phrase.start)
          events.speaking(false, phrase.end)
          events.phrase(phrase, 0)
        }
      }
      return {
        feed(samples) {
          log.fed += samples.length
          deliver((seconds += samples.length / 16_000))
        },
        flush: async () => deliver(Infinity),
        close: async () => void log.closed++,
      }
    },
    ...changes,
  }
  return { engine, phrases, log }
}

/** A computer of its own: an empty data folder, and `home` as the folder the author is in. */
export function computer(): { data: string; home: string } {
  const [data, home] = [folder(), folder()]
  vi.stubEnv('PROMPTER_DATA', data)
  vi.stubEnv('INIT_CWD', home)
  onTestFinished(() => void vi.unstubAllEnvs())
  return { data, home }
}

/** A command that ends by itself. */
export async function run(argv: string[], engine: Engine = fakeEngine().engine) {
  let [out, err] = ['', '']
  const io: Io = { stdout: (text) => void (out += text), stderr: (text) => void (err += text), open() {}, stopped: async () => {} }
  const code = await main(argv, io, engine)
  return { code, out, err }
}

/** The screen, open until `stop`. */
export async function start(argv: string[], engine: Engine = fakeEngine().engine) {
  let [out, err] = ['', '']
  const opened: string[] = []
  const { promise: stopped, resolve: press } = Promise.withResolvers<void>()
  const { promise: listening, resolve: up } = Promise.withResolvers<void>()
  const io: Io = {
    stdout: (text) => void (out += text),
    stderr: (text) => void (err += text),
    open: (url) => void opened.push(url),
    stopped() {
      up()
      return stopped
    },
  }
  const ended = main(['--port=0', ...argv], io, engine)
  const stop = () => (press(), ended)
  onTestFinished(async () => void (await stop()))
  await Promise.race([listening, ended.then((code) => { throw new Error(`it ended with ${code}: ${err}`) })])
  const [url] = out.match(/http:\/\/127\.0\.0\.1:\d+/)!
  return { url, opened, stop, page: () => openPage(url), get out() { return out }, get err() { return err } }
}

export const missing = (total: number) => async (progress: Progress) => {
  progress('encoder', total / 2, total)
  progress('encoder', total, total)
  return {} as never
}
