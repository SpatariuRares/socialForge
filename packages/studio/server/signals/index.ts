import type { CalendarSource } from '../calendar'
import type { SignalsConfig } from './config'
import { localToday } from './days'
import { emptyDays } from './emptyDays'
import { weeklyReels } from './reelQuota'

export { signalsConfigFromEnv, type SignalsConfig } from './config'

export interface SignalsOptions extends SignalsConfig {
  /** Today's ISO date, read on every load. Defaults to this machine's date. */
  today?: () => string
}

/**
 * Wrap a calendar source so its data carries the planning signals, computed
 * on whatever posts the source returns.
 */
export function withSignals(source: CalendarSource, options: SignalsOptions): CalendarSource {
  const today = options.today ?? (() => localToday())
  return async () => {
    const data = await source()
    return {
      ...data,
      signals: {
        postsPerDay: options.postsPerDay,
        emptyDays: emptyDays(data.posts, { today: today(), postsPerDay: options.postsPerDay }),
        reelQuota: options.reelQuota,
        weeklyReels: weeklyReels(data.posts),
      },
    }
  }
}
