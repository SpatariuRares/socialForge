// A private bucket in memory, a simulated Insights API and one cron run, for the collector's tests. No network.
import { createCollector, type Env } from '../src/index'
import type { AnalyticsBucket } from '../src/bucket'

/** An invented token: never a real one. */
export const TEST_TOKEN = 'IGexample-analytics-token-not-real'

export const tokenFile = (token = TEST_TOKEN) =>
  JSON.stringify({ version: 1, token, refreshed_at: '2026-12-01T00:00:00Z', expires_at: '2027-01-30T00:00:00Z' })

/** A simulated R2 bucket: the subset of the binding the collector uses. */
export function memoryBucket(files: Record<string, unknown> = {}) {
  const objects = new Map<string, string>()
  for (const [key, value] of Object.entries(files)) objects.set(key, typeof value === 'string' ? value : JSON.stringify(value))
  const puts: string[] = []
  /** Keys whose next put fails, as a bucket outage would. */
  const failing = new Set<string>()
  const bucket: AnalyticsBucket = {
    async get(key) {
      const body = objects.get(key)
      return body === undefined ? null : { text: async () => body }
    },
    async put(key, value) {
      if (failing.has(key)) throw new Error(`simulated R2 failure for ${key}`)
      puts.push(key)
      objects.set(key, value)
      return null
    },
  }
  return {
    bucket,
    objects,
    puts,
    failing,
    json: (key: string) => JSON.parse(objects.get(key) ?? 'null'),
  }
}

export interface InsightsCall {
  media: string
  metrics: string[]
  token: string | null
}

/** A reply of the simulated API; `headers` carries the usage headers (X-App-Usage, X-Business-Use-Case-Usage). */
type Answer = { status: number; body: unknown; headers?: Record<string, string> }

/**
 * A simulated `GET /v27.0/<media>/insights` of graph.instagram.com. `values`
 * gives each media's metric values; a metric it does not name is absent from
 * the answer, as Meta leaves out an unavailable one. `answer` overrides the
 * reply of one call, with its status, body and headers.
 */
export function simulatedInsights(options: {
  values?: Record<string, Record<string, number>>
  answer?: (call: InsightsCall) => Answer | undefined
} = {}) {
  const calls: InsightsCall[] = []
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const match = /^\/v27\.0\/([^/]+)\/insights$/.exec(url.pathname)
    if (url.origin !== 'https://graph.instagram.com' || !match) throw new TypeError(`unexpected request ${url.pathname}`)
    const call: InsightsCall = {
      media: match[1]!,
      metrics: (url.searchParams.get('metric') ?? '').split(',').filter(Boolean),
      token: url.searchParams.get('access_token'),
    }
    calls.push(call)
    const custom = options.answer?.(call)
    if (custom) return new Response(JSON.stringify(custom.body), { status: custom.status, headers: custom.headers ?? {} })
    const values = options.values?.[call.media] ?? {}
    const data = call.metrics
      .filter((name) => name in values)
      .map((name) => ({ name, period: 'lifetime', values: [{ value: values[name] }], id: `${call.media}/insights/${name}/lifetime` }))
    return new Response(JSON.stringify({ data }), { status: 200 })
  }
  return { fetch, calls }
}

const offline: typeof fetch = async () => {
  throw new TypeError('no network in tests')
}

/** Run one cron invocation at `at` (an ISO instant) with the Worker's `env`; returns the log lines. */
export async function runCollector(at: string, env: Record<string, unknown>, fetcher: typeof fetch = offline) {
  const lines: string[] = []
  const original = console.log
  console.log = (...args: unknown[]) => void lines.push(args.map(String).join(' '))
  try {
    const worker = createCollector({ fetch: fetcher })
    const controller = { scheduledTime: Date.parse(at), cron: '0 * * * *', noRetry() {} }
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
    await worker.scheduled!(controller as ScheduledController, env as unknown as Env, ctx)
  } finally {
    console.log = original
  }
  return lines
}
