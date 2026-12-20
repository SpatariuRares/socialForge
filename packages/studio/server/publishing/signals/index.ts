import type { CalendarSource } from '../calendar'
import type { SignalsConfig } from './config'
import { localToday } from './days'
import { emptyDays, horizonEnd } from './emptyDays'
import { weeklyReels } from './reelQuota'

export { signalsConfigFromEnv, type SignalsConfig } from './config'

export interface SignalsOptions extends Omit<SignalsConfig, 'horizonDays'> {
  /** Days after today checked for empty days (`STUDIO_HORIZON_DAYS`). Default 0: up to the last scheduled post. */
  horizonDays?: number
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
    const day = today()
    const range = { today: day, postsPerDay: options.postsPerDay, horizonDays: options.horizonDays ?? 0 }
    const end = horizonEnd(data.posts, range)
    const covered = data.posts.reduce<string | undefined>(
      (last, { date }) => (date >= day && (last === undefined || date > last) ? date : last),
      undefined,
    )
    return {
      ...data,
      signals: {
        postsPerDay: options.postsPerDay,
        emptyDays: emptyDays(data.posts, range),
        reelQuota: options.reelQuota,
        weeklyReels: weeklyReels(data.posts),
        horizonDays: range.horizonDays,
        ...(end && { horizonEnd: end }),
        ...(covered && { coveredUntil: covered }),
      },
    }
  }
}
