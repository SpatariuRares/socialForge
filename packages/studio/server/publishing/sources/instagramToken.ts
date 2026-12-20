/**
 * The Instagram token the publisher keeps in the profile's private bucket,
 * `token.json` (`contracts/queue/schema/token.schema.json`: `version` 1 and
 * `token`, refreshed by the Worker). Studio only reads it: it never refreshes,
 * writes or shows it, and no problem it reports holds it.
 */
import { r2Client } from '../scheduling/r2Client'
import type { R2Config, R2StoreOptions } from '../scheduling/r2Store'
import type { TokenSource } from './instagram'

export const TOKEN_KEY = 'token.json'

/**
 * The token of `token.json`, read on each call. Without the file, `fallback`
 * (the profile's `STUDIO_INSTAGRAM_TOKEN`) when set, else a problem.
 */
export function bucketToken(config: R2Config, options: R2StoreOptions = {}, fallback?: string): TokenSource {
  const r2 = r2Client(config, options)
  const path = `${config.privateBucket}/${TOKEN_KEY}`
  return async () => {
    const object = await r2.get('private', TOKEN_KEY)
    if (!object) {
      if (fallback) return { token: fallback }
      return { problem: { path, message: `no ${TOKEN_KEY} yet: the publisher writes it on its first round; posts published outside Studio are not detected` } }
    }
    let data: { version?: unknown; token?: unknown } | null = null
    try {
      data = JSON.parse(object.text)
    } catch {
      // Reported below, without the file's content.
    }
    if (typeof data !== 'object' || data === null || data.version !== 1 || typeof data.token !== 'string' || data.token === '') {
      return { problem: { path, message: `${TOKEN_KEY} is not a token the publisher writes (version 1)` } }
    }
    return { token: data.token }
  }
}
