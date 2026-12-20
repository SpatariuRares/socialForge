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

/** What the Worker gets besides the bucket: its token secret and its network. */
export interface CronOptions {
  /** The INSTAGRAM_ACCESS_TOKEN secret, TEST_SECRET by default; pass undefined for an unset one. */
  seed?: string
  /** The network; by default every request fails, so no test reaches Meta. */
  fetch?: typeof fetch
  /** How the round waits between status reads; by default it does not wait at all. */
  sleep?: (ms: number) => Promise<void>
  /** The Worker's vars (wrangler.jsonc `vars`); none by default, so the defaults apply. */
  vars?: Record<string, string>
}

/** Vars that turn the spacing off, for tests that publish several items in one round. */
export const NO_SPACING = { PUBLISH_SPACING_MINUTES: '0' }

/** The secret of rounds that do not test the token: invented. */
export const TEST_SECRET = 'IGexample-test-secret-not-real'

const offline: typeof fetch = async () => {
  throw new TypeError('no network in tests')
}

/** Run one cron round at `at` (an ISO instant) against `bucket`. */
export async function runCron(at: string, bucket: QueueBucket, publishDue?: PublishDue, options: CronOptions = {}) {
  const worker = createPublisher(publishDue, { fetch: options.fetch ?? offline, sleep: options.sleep ?? (async () => {}) })
  const seed = 'seed' in options ? options.seed : TEST_SECRET
  const env = { ...options.vars, QUEUE: bucket, INSTAGRAM_ACCESS_TOKEN: seed } as unknown as Env
  const controller = { scheduledTime: Date.parse(at), cron: '*/15 * * * *', noRetry() {} }
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  await worker.scheduled!(controller as ScheduledController, env, ctx)
}

/** Run one cron round at `at` with the Worker's whole `env` (several bindings, secrets and vars). */
export async function runWorker(at: string, env: Record<string, unknown>, publishDue?: PublishDue, options: CronOptions = {}) {
  const worker = createPublisher(publishDue, { fetch: options.fetch ?? offline, sleep: options.sleep ?? (async () => {}) })
  const controller = { scheduledTime: Date.parse(at), cron: '*/15 * * * *', noRetry() {} }
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  await worker.scheduled!(controller as ScheduledController, env as unknown as Env, ctx)
}
