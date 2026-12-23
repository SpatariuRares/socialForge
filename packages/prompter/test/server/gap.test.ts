/** The time of a session when the microphone, or the whole computer, stops for a while. */
import { describe, expect, test } from 'vitest'
import { steadyClock } from '../../src/server/clock.ts'
import { startRecording } from '../../src/server/recording.ts'
import { SAMPLE_RATE, type ToPage } from '../../src/types.ts'
import { draft, fakeParts, heard } from './fakes.ts'

const PIECE = SAMPLE_RATE / 10

/** A take whose microphone and clock are in the hands of the test. */
async function take() {
  const { parts, log, listener } = fakeParts()
  const said: ToPage[] = []
  const clock = { now: 500 }
  let ended = false
  const recording = await startRecording(
    parts, { draft, director: false, clock: () => clock.now, onEnd: () => void (ended = true) }, (message) => said.push(message),
  )
  return {
    log, clock, said, recording, listener,
    get ended() { return ended },
    seconds: () => log.samples.length / SAMPLE_RATE,
    /** Time goes by and the microphone gives it all. */
    speak(seconds: number, loudness = 0.5) {
      for (let n = 0; n < Math.round(seconds * 10); n++) {
        clock.now += 0.1
        recording.feed(new Float32Array(PIECE).fill(loudness))
      }
    },
    /** Pieces that were waiting somewhere and arrive all at once. */
    burst(seconds: number) {
      for (let n = 0; n < Math.round(seconds * 10); n++) recording.feed(new Float32Array(PIECE).fill(0.5))
    },
  }
}

const gaps = (said: ToPage[]) => said.flatMap((message) => (message.type === 'gap' ? [message.seconds] : []))

describe('a gap in the microphone', () => {
  test('becomes silence of the same length, where it was, for the disk and for the listener', async () => {
    const t = await take()
    t.speak(3)
    t.clock.now += 20
    t.speak(2, 0.25)
    expect(t.seconds()).toBeCloseTo(25, 1)
    expect(t.log.heard).toEqual(t.log.samples)
    const at = (second: number) => t.log.samples[Math.round(second * SAMPLE_RATE)]
    expect([at(2.9), at(3.1), at(22.9), at(23.1)]).toEqual([0.5, 0, 0, 0.25])
    expect(t.log.ticks.at(-1)).toBeCloseTo(25, 1)
    expect(gaps(t.said)).toEqual([20])
  })

  test('is not lost when the take ends right after it', async () => {
    const t = await take()
    t.speak(3)
    t.clock.now += 20
    t.speak(0.2)
    await t.recording.end()
    expect(t.seconds()).toBeCloseTo(23.2, 1)
  })

  test('made of many small ones is noticed too', async () => {
    const t = await take()
    for (let n = 0; n < 10; n++) {
      t.speak(1)
      t.clock.now += 0.5
    }
    t.speak(2)
    expect(17 - t.seconds()).toBeLessThan(1.1)
  })

  test.each([0.4, 0.9])('is not a piece that comes %f s late', async (late) => {
    const t = await take()
    t.speak(1)
    t.clock.now += late
    t.burst(late)
    t.speak(1)
    t.clock.now += late
    t.speak(1)
    expect(t.seconds()).toBeCloseTo(3 + late, 1)
    expect(gaps(t.said)).toEqual([])
  })

  test('is not a stall after which everything arrives: the time is not counted twice', async () => {
    const t = await take()
    t.speak(3)
    t.clock.now += 6
    t.burst(6)
    t.speak(5)
    expect(t.seconds()).toBeCloseTo(14, 1)
    expect(t.log.samples).not.toContain(0)
    expect(gaps(t.said)).toEqual([])
  })

  test('is measured well when the first pieces were late themselves', async () => {
    const t = await take()
    t.clock.now += 3
    t.burst(3)
    t.speak(2)
    t.clock.now += 2
    t.speak(3)
    expect(t.seconds()).toBeCloseTo(10, 1)
  })

  test('longer than five minutes ends the take, with a message and without the silence', async () => {
    const t = await take()
    t.listener.pending = heard('metto il lievito')
    t.speak(3)
    t.clock.now += 301
    t.speak(2)
    expect(t.ended).toBe(true)
    await t.recording.end()
    expect(t.seconds()).toBeCloseTo(3, 1)
    expect(t.said.map(({ type }) => type).filter((type) => type !== 'loading')).toEqual(['error', 'box', 'moment', 'finished'])
    expect(t.said).toContainEqual({ type: 'error', message: expect.stringContaining('5 minuti') })
    expect(t.log.closed).toEqual({ listener: 1, store: 1 })
  })
})

describe('the clock', () => {
  /** What it says after each reading of the wall clock and of the uptime. */
  function read(readings: [wall: number, up: number][]) {
    let at = 0
    const clock = steadyClock(() => readings[at]![0], () => readings[at]![1])
    return readings.slice(1).map(() => (at++, clock()))
  }

  test('counts what the wall clock counts, sleep included', () => {
    expect(read([[1000, 50], [1000.1, 50], [1000.2, 51], [4600.2, 3650]])).toEqual([0.1, 0.2, 3600.2].map((second) => expect.closeTo(second, 6)))
  })

  test('does not follow a wall clock that is set', () => {
    expect(read([[1000, 50], [1001, 51], [4601, 51], [4602, 52], [100, 53]])).toEqual([1, 1, 2, 3])
  })
})
