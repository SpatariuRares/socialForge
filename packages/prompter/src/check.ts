/** `prompter check`: a recording heard and judged as a take, without the screen and as fast as it goes. */

import { setImmediate as breathe } from 'node:timers/promises'
import type { Moment, Session } from '../../../contracts/bloopers/bloopers.ts'
import type { ModelPaths } from './engine/models.ts'
import type { Engine } from './listening.ts'
import { newTake } from './screen.ts'
import { SAMPLE_RATE } from './types.ts'

/** Samples given at a time, as many as the page sends. */
const PIECE = SAMPLE_RATE / 10

/** The moments of a recording, 16-bit samples at SAMPLE_RATE. `complain` gets what the engine could not hear. */
export async function check(sound: Int16Array, engine: Engine, models: ModelPaths, complain: (message: string) => void): Promise<Moment[]> {
  const take = newTake()
  const listener = await engine.listen(models, {
    speaking() {},
    pace() {},
    phrase: (heard) => void take.phrase(heard),
    error: ({ message }) => complain(message),
  })
  try {
    for (let at = 0; at < sound.length; at += PIECE) {
      listener.feed(Float32Array.from(sound.subarray(at, at + PIECE), (sample) => sample / 32_768))
      // The answers of the models arrive between one piece and the next.
      await breathe()
    }
    await listener.flush()
  } finally {
    await listener.close()
  }
  return take.moments()
}

/** 0:07.5 */
export function clock(seconds: number): string {
  const tenths = Math.round(seconds * 10)
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`
}

/** One line for each moment. */
export function momentLines(moments: Session['moments']): string[] {
  return moments.map((moment) => {
    const line = `${clock(moment.session[0]).padStart(7)}-${clock(moment.session[1]).padEnd(7)}  ${moment.kind.padEnd(10)}  «${moment.said}»`
    return [line, ...details(moment, moments)].join('  ')
  })
}

function details(moment: Moment, moments: Moment[]): string[] {
  if (moment.kind === 'note') return [moment.verdict ?? 'unclear']
  if (moment.kind === 'repetition') return []
  const again = moments.find(({ id }) => id === moment.repeated_by)
  return [
    ...(moment.words.length ? [`doubtful: ${moment.words.join(', ')}`] : []),
    `sounds: «${moment.heard}»`,
    ...(again ? [`said again at ${clock(again.session[0])}`] : []),
  ]
}
