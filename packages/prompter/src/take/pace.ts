import type { Band, TakeEvent } from '../types.ts'
import type { TakeSettings } from './settings.ts'

/** Less speech than this says nothing about its pace. */
const ENOUGH_S = 1
/** After a silence this long the pace before it no longer counts. */
const FORGET_S = 8
/** How much of each new measure is believed at once. */
const NEW_PART = 0.5
/** How far below a limit the pace goes before the band changes back, in words per second. */
const BACK = 0.3

/** Words per second, smoothed: the author reads the band at a glance, so it must not flicker. */
export function createPace({ calmUpTo, briskUpTo }: TakeSettings) {
  let last: { speed: number; band: Band; at: number } | null = null

  return (words: number, seconds: number, at: number): TakeEvent[] => {
    if (seconds < ENOUGH_S) return []
    const now = words / seconds
    if (last && at - last.at > FORGET_S) last = null
    const speed = last ? last.speed + NEW_PART * (now - last.speed) : now
    const brisk = calmUpTo - (last && last.band !== 'calm' ? BACK : 0)
    const fast = briskUpTo - (last?.band === 'fast' ? BACK : 0)
    const band = speed > fast ? 'fast' : speed > brisk ? 'brisk' : 'calm'
    last = { speed, band, at }
    return [{ type: 'pace', wordsPerSecond: Math.round(speed * 10) / 10, band }]
  }
}
