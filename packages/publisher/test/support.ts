// A private bucket in memory and one cron round, for the publisher's tests. No network.
import { createPublisher, type Env, type PublishDue } from '../src/index'
import type { QueueBucket } from '../src/bucket'

/** A simulated R2 bucket: the subset of the binding the publisher uses. */
export function memoryBucket(files: Record<string, unknown> = {}) {
  const objects = new Map<string, string>()
  for (const [key, value] of Object.entries(files))
    objects.set(key, typeof value === 'string' ? value : JSON.stringify(value))
  const bucket: QueueBucket = {
    async get(key) {
      const body = objects.get(key)
      return body === undefined ? null : { text: async () => body }
    },
    async put(key, value) {
      objects.set(key, value)
      return null
    },
  }
  return {
    bucket,
    objects,
    /** The keys under reports/, sorted. */
    reports: () => [...objects.keys()].filter((key) => key.startsWith('reports/')).sort(),
    json: (key: string) => JSON.parse(objects.get(key) ?? 'null'),
  }
}

/** Run one cron round at `at` (an ISO instant) against `bucket`. */
export async function runCron(at: string, bucket: QueueBucket, publishDue?: PublishDue) {
  const worker = createPublisher(publishDue)
  const env = { QUEUE: bucket } as unknown as Env
  const controller = { scheduledTime: Date.parse(at), cron: '*/15 * * * *', noRetry() {} }
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  await worker.scheduled!(controller as ScheduledController, env, ctx)
}
