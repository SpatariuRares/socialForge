import { describe, expect, test } from 'vitest'
import { join } from 'node:path'
import { page, run, write } from './support.ts'

// The collector is a Worker (Cloudflare types, not Node's): its test support is
// loaded at run time, so this Node-typed file does not pull the Worker types in.
interface Store {
  bucket: unknown
  json(key: string): { readings: Record<string, unknown> }
}
interface WorkerSupport {
  tokenFile(): string
  memoryBucket(files: Record<string, unknown>): Store
  simulatedInsights(options: { values: Record<string, Record<string, number>> }): { fetch: typeof fetch; calls: unknown[] }
  runCollector(at: string, env: Record<string, unknown>, fetcher: typeof fetch): Promise<string[]>
}
const workerSupport = async () => (await import(new URL('../worker/test/support.ts', import.meta.url).href)) as WorkerSupport

const reel = { post: '2026-12-01-bitter-lesson', format: 'reel', id: '17900000011', published: '2026-12-01T09:15:00+01:00' }

describe('a reel the collector followed is reported like a carousel', () => {
  test('the day 7 JSON report returns its avg_watch_s and skip_pct, and a second run returns the same', async () => {
    const { tokenFile, memoryBucket, simulatedInsights, runCollector } = await workerSupport()
    const store = memoryBucket({ 'token.json': tokenFile(), 'analytics/follow.json': { version: 1, posts: [reel] } })
    const api = simulatedInsights({
      values: {
        '17900000011': {
          views: 4000, reach: 3100, saved: 62, shares: 31, likes: 210, comments: 12, total_interactions: 315,
          ig_reels_avg_watch_time: 11400, ig_reels_video_view_total_time: 45600000, reels_skip_rate: 38.2,
        },
      },
    })
    const { content } = page()
    // What Studio does with the readings (#70): each reading copied as is into insights.json[<format>].readings.
    const collectAndReport = async (at: string) => {
      await runCollector(at, { QUEUE: store.bucket }, api.fetch)
      write(join(content, 'published', reel.post, 'insights.json'), {
        [reel.format]: { id: reel.id, published: reel.published, readings: store.json(`analytics/readings/${reel.id}.json`).readings },
      })
      // No --renders: the report only warns that the post has no Handoff.
      const { out, code } = run('report', '7', '--json', `--content=${content}`)
      expect(code).toBe(0)
      return JSON.parse(out)
    }

    const first = await collectAndReport('2026-12-08T09:15:00Z')
    expect(first.checkpoint).toBe(7)
    expect(first.rows).toHaveLength(1)
    expect(first.rows[0]).toMatchObject({
      post: reel.post, kind: 'reel', reading: 7,
      views: 4000, reach: 3100, saved: 62, shares: 31, interactions: 315,
      avg_watch_s: 11.4, skip_pct: 38.2, follows: null, profile_visits: null,
    })

    const second = await collectAndReport('2026-12-08T10:15:00Z')
    expect(second).toEqual(first)
    expect(api.calls).toHaveLength(1)
  })
})
