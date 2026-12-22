// What the tests share: a Context of fakes only (no keychain, no network, no real codex or agy),
// and a fetch that answers scripted replies and keeps the requests.
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run as ffmpegRun } from '../../src/media/index.ts'
import type { Context } from '../../src/images/context.ts'
import { TIMEOUTS } from '../../src/images/context.ts'
import { memoryStore, noStore, type OpenedStore } from '../../src/images/credentials.ts'
import type { Fetch } from '../../src/images/http.ts'
import { exec } from '../../src/images/process.ts'
import { fixedTools } from '../../src/images/tools.ts'

export interface Sent {
  url: string
  method: string
  headers: Record<string, string>
  body: Buffer
}

export interface Scripted {
  status: number
  type?: string
  body: Uint8Array | string
}

/** A fetch that answers `replies(url)` in order and keeps every request in `sent`; a URL without
 * replies is refused, as a closed port refuses it. */
export function fakeFetch(replies: (url: string) => Scripted[] | null): { fetch: Fetch; sent: Sent[] } {
  const sent: Sent[] = []
  const fetch: Fetch = async (url, init) => {
    const queue = replies(url)
    if (queue === null) {
      throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) })
    }
    sent.push({ url, method: init.method, headers: { ...init.headers }, body: Buffer.from(init.body ?? new Uint8Array()) })
    const reply = queue.shift() ?? { status: 599, body: 'no reply scripted' }
    const body = typeof reply.body === 'string' ? Buffer.from(reply.body, 'utf8') : Buffer.from(reply.body)
    return new Response(body, { status: reply.status, headers: { 'Content-Type': reply.type ?? 'application/json' } })
  }
  return { fetch, sent }
}

/** A Context of fakes: `print` collects the lines, nothing is slept. */
export function fakeContext(options: Partial<Context> & { store?: OpenedStore; lines?: string[] } = {}): Context {
  const env = options.env ?? {}
  const lines = options.lines ?? []
  return {
    env,
    keys: options.keys ?? { env, store: async () => options.store ?? noStore() },
    fetch: options.fetch ?? fakeFetch(() => null).fetch,
    tools: options.tools ?? fixedTools({}),
    ffmpeg: options.ffmpeg ?? ffmpegRun,
    exec: options.exec ?? exec,
    timeouts: options.timeouts ?? TIMEOUTS,
    sleep: options.sleep ?? (async () => {}),
    print: options.print ?? ((line) => void lines.push(line)),
    temporary: options.temporary ?? (() => realpathSync(mkdtempSync(join(tmpdir(), 'media-gen-')))),
  }
}

export { memoryStore }
