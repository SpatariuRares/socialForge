import { localQueueStore } from './localStore'
import { r2QueueStore, type R2Config, type R2StoreOptions } from './r2Store'
import type { QueueStore } from './store'

/** The store scheduling writes to: R2 when it is configured, else the local `STUDIO_QUEUE` folder, else none. */
export function queueStoreFromConfig(
  config: { r2?: R2Config; queueDir?: string },
  options: R2StoreOptions = {},
): { store: QueueStore; where: string } | undefined {
  if (config.r2) return { store: r2QueueStore(config.r2, options), where: `the R2 bucket ${config.r2.privateBucket}` }
  if (config.queueDir) return { store: localQueueStore(config.queueDir), where: `the local queue folder ${config.queueDir}` }
  return undefined
}
