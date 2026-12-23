/** The speech engine: samples in, phrases heard by both models out. */

import { fork } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { type Heard, type Listener, type ListenerEvents, SAMPLE_RATE } from '../types.ts'
import { layWords, readAlphabet, type Sounds, written } from './align.ts'
import { sileroDetector } from './detector.ts'
import { type ModelProcess, startModel } from './model.ts'
import type { ModelPaths } from './models.ts'
import { countWords, paceMeter } from './pace.ts'
import { cutPhrases, type Phrase, rms, type VoiceDetector } from './phrases.ts'
import { type ContextAnswer, wordsOf } from './words.ts'

export type ModelKind = 'context' | 'literal'

export interface ListenerOptions {
  models: ModelPaths
  /** The tests put their own in place of Silero and of the two processes. */
  detector?: VoiceDetector
  fork?: (kind: ModelKind, models: ModelPaths) => ModelProcess
}

/** A TypeScript child needs tsx even when the parent was started in another way, as in an editor or in the tests. */
function forkModel(kind: ModelKind, models: ModelPaths): ModelProcess {
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href
  return fork(fileURLToPath(new URL('./child.ts', import.meta.url)), [kind, JSON.stringify(models)], {
    execArgv: ['--import', tsx],
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  })
}

/** Resolves once both models are loaded. */
export async function createListener(options: ListenerOptions, events: ListenerEvents): Promise<Listener> {
  const { models, fork = forkModel } = options
  const alphabet = readAlphabet(JSON.parse(await readFile(models.vocabulary, 'utf8')))
  let closed = false
  const report = (message: string) => {
    if (!closed) events.error(message)
  }

  const started = await Promise.allSettled([
    startModel<ContextAnswer>('context', () => fork('context', models), report),
    startModel<Sounds>('literal', () => fork('literal', models), report),
  ])
  const [first, second] = started
  if (first.status === 'rejected' || second.status === 'rejected') {
    for (const model of started) if (model.status === 'fulfilled') await model.value.close()
    throw (first.status === 'rejected' ? first : (second as PromiseRejectedResult)).reason
  }
  const [context, literal] = [first.value, second.value]

  let delivered = Promise.resolve()

  const hear = (phrase: Phrase) => {
    const closedAt = performance.now()
    const answers = Promise.all([context.ask(phrase.samples), literal.ask(phrase.samples)])
    delivered = delivered.then(async () => {
      const [said, sounds] = await answers
      if (!said || !sounds || closed) return
      try {
        const start = phrase.start / SAMPLE_RATE
        const heard: Heard = {
          start,
          end: phrase.end / SAMPLE_RATE,
          said: said.text.trim(),
          heard: written(sounds, alphabet),
          words: layWords(wordsOf(said), sounds, alphabet).map((word) => ({ ...word, start: start + word.start, end: start + word.end })),
        }
        events.phrase(heard, Math.round(phrase.waited * 1000 + performance.now() - closedAt))
      } catch (error) {
        report(`A phrase was lost: ${(error as Error).message}`)
      }
    })
  }

  const cutter = cutPhrases(options.detector ?? sileroDetector(models.vad), { speaking: events.speaking, phrase: hear })
  const meter = paceMeter()

  /** Only while the author is loud: a decoding that starts in a silence would still run when the phrase closes. */
  const loud = () => rms(cutter.between(cutter.now - SAMPLE_RATE / 10, cutter.now)) > rms(cutter.between(cutter.now - 2 * SAMPLE_RATE, cutter.now)) / 2

  const measurePace = async () => {
    if (cutter.start === null || literal.busy || !loud()) return
    const piece = meter.next(cutter.now, cutter.start)
    if (!piece) return
    const sounds = await literal.ask(cutter.between(piece.from, piece.to))
    if (!sounds || closed) return
    const { words, seconds } = meter.add(piece, countWords(sounds, alphabet))
    events.pace(words, seconds, piece.to / SAMPLE_RATE)
  }

  return {
    feed(samples) {
      if (closed) return
      cutter.feed(samples)
      void measurePace()
    },
    async flush() {
      if (!closed) cutter.end()
      await delivered
    },
    async close() {
      closed = true
      await Promise.all([context.close(), literal.close()])
      await delivered
    },
  }
}
