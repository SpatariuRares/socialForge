import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join as joinPath } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createListener, type ModelKind } from '../../src/engine/listener.ts'
import type { FromModel, ModelProcess, ToModel } from '../../src/engine/model.ts'
import type { ModelPaths } from '../../src/engine/models.ts'
import type { Heard, Listener } from '../../src/types.ts'
import { SAMPLE_RATE } from '../../src/types.ts'
import { join, loudnessDetector, sounds, tone, VOCABULARY } from './support.ts'

let folder: string
let models: ModelPaths
let listener: Listener | undefined
beforeEach(async () => {
  folder = await mkdtemp(joinPath(tmpdir(), 'prompter-listener-'))
  const vocabulary = joinPath(folder, 'vocab.json')
  await writeFile(vocabulary, JSON.stringify(VOCABULARY))
  models = { vocabulary } as ModelPaths
})
afterEach(async () => {
  await listener?.close()
  listener = undefined
  await rm(folder, { recursive: true, force: true })
})

/** What each model answers to any phrase: "ciao", said well. */
const CIAO = {
  context: { text: ' Ciao.', tokens: [' Ciao', '.'], timestamps: [0.3, 0.6], durations: [0.3, 0.08], logProbs: [Math.log(0.9), 0] },
  literal: sounds('_____c_i_a_o____'),
}

/** The process of a model, which answers when the test says so. */
class FakeProcess extends EventEmitter<{ message: [FromModel]; exit: [number | null, string | null]; error: [Error] }> {
  asked: ToModel[] = []
  killed = false
  readonly kind: ModelKind
  readonly automatic: boolean
  constructor(kind: ModelKind, automatic: boolean) {
    super()
    this.kind = kind
    this.automatic = automatic
  }
  send(message: ToModel) {
    this.asked.push(message)
    if (this.automatic) queueMicrotask(() => this.reply())
  }
  reply(answer: unknown = CIAO[this.kind]) {
    this.emit('message', { type: 'answer', id: this.asked.shift()!.id, answer })
  }
  kill() {
    this.killed = true
    queueMicrotask(() => this.emit('exit', null, 'SIGTERM'))
  }
}

async function start({ automatic = true, load = (child: FakeProcess) => void child.emit('message', { type: 'ready' }) } = {}) {
  const events = { speaking: vi.fn(), pace: vi.fn(), phrase: vi.fn<(heard: Heard) => void>(), error: vi.fn() }
  const children: Record<ModelKind, FakeProcess[]> = { context: [], literal: [] }
  const fork = (kind: ModelKind): ModelProcess => {
    const child = new FakeProcess(kind, automatic)
    children[kind].push(child)
    queueMicrotask(() => load(child))
    return child
  }
  listener = await createListener({ models, detector: loudnessDetector(), fork }, events)
  return { events, children, listener }
}

const phrase = (seconds = 0.5) => join(tone(seconds), tone(0.5, 0))
const settled = () => new Promise((resolve) => setImmediate(resolve))

test('a phrase arrives with both texts and its words in the seconds of the session', async () => {
  const { events, listener } = await start()
  listener.feed(join(tone(2, 0), phrase()))
  await listener.flush()
  expect(events.speaking.mock.calls.map(([on]) => on)).toEqual([true, false])
  const [heard] = events.phrase.mock.calls[0]!
  expect(heard).toMatchObject({ said: 'Ciao.', heard: 'ciao', words: [{ word: 'Ciao.', heard: 'ciao' }] })
  expect(heard.start).toBeCloseTo(1.7, 1)
  expect(heard.words[0]!.start).toBeCloseTo(heard.start + 0.1)
})

test('both models get the same samples at once, and phrases come in order even when a model is late', async () => {
  const { events, children, listener } = await start({ automatic: false })
  listener.feed(join(phrase(), phrase()))
  const [context, literal] = [children.context[0]!, children.literal[0]!]
  expect(context.asked).toHaveLength(2)
  expect(context.asked[0]!.samples).toEqual(literal.asked[0]!.samples)
  context.reply()
  context.reply()
  literal.emit('message', { type: 'answer', id: literal.asked[1]!.id, answer: CIAO.literal })
  await settled()
  expect(events.phrase).not.toHaveBeenCalled()
  literal.reply()
  await listener.flush()
  const starts = events.phrase.mock.calls.map(([heard]) => heard.start)
  expect(starts).toHaveLength(2)
  expect(starts[0]).toBeLessThan(starts[1]!)
})

test('flush closes the phrase in progress and waits for it', async () => {
  const { events, listener } = await start()
  listener.feed(tone(1))
  expect(events.phrase).not.toHaveBeenCalled()
  await listener.flush()
  expect(events.phrase).toHaveBeenCalledOnce()
})

test('a model that stops is reported, starts again and answers the phrase it was on', async () => {
  const { events, children, listener } = await start({ automatic: false })
  listener.feed(phrase())
  children.context[0]!.reply()
  children.literal[0]!.emit('exit', null, 'SIGSEGV')
  expect(events.error.mock.calls).toMatchObject([[{ message: 'The literal model stopped: SIGSEGV. It is starting again.', italian: expect.stringContaining('sta ripartendo') }]])
  children.literal[1]!.reply()
  await listener.flush()
  expect(events.phrase).toHaveBeenCalledOnce()
})

test('a model that stops twice is not started again, and nothing hangs', async () => {
  const { events, children, listener } = await start({ automatic: false })
  listener.feed(phrase())
  children.literal[0]!.emit('exit', 1, null)
  children.literal[1]!.emit('exit', 1, null)
  children.context[0]!.reply()
  listener.feed(phrase())
  children.context[0]!.reply()
  await listener.flush()
  expect(children.literal).toHaveLength(2)
  expect(events.error).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'The literal model stopped again: exit code 1. Start the prompter again.' }))
  expect(events.phrase).not.toHaveBeenCalled()
})

test('a phrase a model cannot read is reported and the next one still comes', async () => {
  const { events, children, listener } = await start({ automatic: false })
  listener.feed(join(phrase(), phrase()))
  const [context, literal] = [children.context[0]!, children.literal[0]!]
  context.emit('message', { type: 'failed', id: context.asked.shift()!.id, reason: 'out of memory' })
  context.reply()
  literal.reply()
  literal.reply()
  await listener.flush()
  expect(events.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'The context model could not read a phrase: out of memory.' }))
  expect(events.phrase).toHaveBeenCalledOnce()
})

test('a model that cannot be loaded says why and leaves no process behind', async () => {
  const all: FakeProcess[] = []
  const load = (child: FakeProcess) => {
    all.push(child)
    if (child.kind === 'context') return void child.emit('message', { type: 'ready' })
    child.emit('message', { type: 'broken', reason: 'the file is damaged.' })
    child.emit('exit', 1, null)
  }
  await expect(start({ load })).rejects.toThrow('The literal model did not start: the file is damaged.')
  expect(all.find(({ kind }) => kind === 'context')!.killed).toBe(true)
})

test('close ends both processes and settles what was waiting, without a word', async () => {
  const { events, children, listener } = await start({ automatic: false })
  listener.feed(phrase())
  const flushed = listener.flush()
  await listener.close()
  await flushed
  expect([children.context[0]!.killed, children.literal[0]!.killed]).toEqual([true, true])
  expect(events.error).not.toHaveBeenCalled()
  expect(events.phrase).not.toHaveBeenCalled()
})

/** Feeds as a microphone does, a tenth of a second at a time, and lets the answers in. */
async function speak(listener: Listener, audio: Float32Array) {
  for (let at = 0; at < audio.length; at += SAMPLE_RATE / 10) {
    listener.feed(audio.subarray(at, at + SAMPLE_RATE / 10))
    await settled()
  }
}

test('while the author speaks the pace comes every two seconds, over the last four', async () => {
  const { events, listener } = await start()
  await speak(listener, tone(9))
  const paces = events.pace.mock.calls
  expect(paces).toHaveLength(4)
  const [words, seconds, at] = paces.at(-1)!
  expect(words).toBe(2)
  expect(seconds).toBeCloseTo(4, 0)
  expect(at).toBeCloseTo(8, 0)
})

test('the silence before a phrase does not slow the pace down', async () => {
  const { events, listener } = await start()
  await speak(listener, join(tone(6, 0), tone(1.5)))
  expect(events.pace.mock.calls[0]![1]).toBeLessThan(1.6)
})

test('no pace is asked while the literal model is busy or the author pauses', async () => {
  const { events, children, listener } = await start({ automatic: false })
  await speak(listener, join(phrase(), tone(4)))
  expect(children.literal[0]!.asked).toHaveLength(1)
  children.context[0]!.reply()
  children.literal[0]!.reply()
  await settled()
  await speak(listener, tone(0.3, 0))
  expect(children.literal[0]!.asked).toHaveLength(0)
  expect(events.pace).not.toHaveBeenCalled()
})
