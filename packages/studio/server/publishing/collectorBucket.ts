/**
 * The analytics collector's files in a profile's private bucket
 * (contracts/analytics), as the calendar's Insights steps reach them: the
 * follow list Studio writes, the readings and the status the collector
 * writes. Each one comes with where it is, for a problem of the calendar.
 */
import { r2ReadingsReader, readingsPath, type CollectedReadings } from './collectedReadings'
import { r2StatusReader, statusPath, type StatusFile } from './collectorStatus'
import { followPath, r2FollowWriter, type FollowList } from './followList'
import type { ReadingSchedule } from '../../../../contracts/analytics/follow'
import type { R2Config, R2StoreOptions } from './scheduling/r2Store'

export interface CollectorBucket {
  follow: FollowList
  readings: CollectedReadings
  status: StatusFile
}

/** The collector's files on R2; the follow list names the project's reading `schedule`. */
export function r2CollectorBucket(config: R2Config, options: R2StoreOptions = {}, schedule?: ReadingSchedule): CollectorBucket {
  return {
    follow: { write: r2FollowWriter(config, options, schedule), path: followPath(config) },
    readings: { read: r2ReadingsReader(config, options), path: (mediaId) => readingsPath(config, mediaId) },
    status: { read: r2StatusReader(config, options), path: statusPath(config) },
  }
}
