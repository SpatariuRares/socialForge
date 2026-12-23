import type { Band, TakeEvent } from '../types.ts'
import type { TakeSettings } from './settings.ts'

/** Less speech than this says nothing about its pace. */
const ENOUGH_S = 1
/** After a silence this long the pace before it no longer counts. */
const FORGET_S = 8
/** How much of each new measure is believed at once. */
const NEW_PART = 0.5
/** The number shown stays until the pace is this far from it, in words per second. */
const STEP = 0.2

const tenths = (speed: number): number => Math.round(speed * 10) / 10

/** Words per second, smoothed: the author reads them at a glance, so they must not flicker. The band is that of the number shown. */
export function createPace({ calmUpTo, briskUpTo }: TakeSettings) {
  let last: { speed: number; shown: number; at: number } | null = null

  return (words: number, seconds: number, at: number): TakeEvent[] => {
    if (seconds < ENOUGH_S) return []
    const now = words / seconds
    if (last && at - last.at > FORGET_S) last = null
    const speed = last ? last.speed + NEW_PART * (now - last.speed) : now
    const shown = last && Math.abs(speed - last.shown) < STEP ? last.shown : tenths(speed)
    last = { speed, shown, at }
    const band: Band = shown > briskUpTo ? 'fast' : shown > calmUpTo ? 'brisk' : 'calm'
    return [{ type: 'pace', wordsPerSecond: shown, band }]
  }
}
