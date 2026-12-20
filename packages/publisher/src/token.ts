// The round's Instagram token, kept in token.json in the private bucket as
// contracts/queue/schema/token.schema.json describes it. The Worker secret only
// seeds a missing token.json. The token is refreshed before it expires; a
// failed refresh never stops the round. Warnings never contain the token.
//
// Meta's rules (https://developers.facebook.com/docs/instagram-platform/reference/refresh_access_token):
// a long-lived token lasts 60 days from its refresh, and can be refreshed once
// it is at least 24 hours old and while it has not expired.
import { readText, type QueueBucket } from './bucket'
import type { GraphClient } from './graph'

export const TOKEN_KEY = 'token.json'
const VERSION = 1
const HOUR = 3_600_000
const DAY = 24 * HOUR

/** A seeded token has an unknown age and expiry: refresh it as soon as Meta allows. */
export const REFRESH_SEEDED_AFTER = 24 * HOUR
/** Refresh this long before the expiry: about day 50 of 60, leaving ten days of retries. */
export const REFRESH_BEFORE_EXPIRY = 10 * DAY
/** Under this much time to expiry every round warns in its report. */
export const EXPIRY_WARNING = 7 * DAY

interface Saved {
  version: typeof VERSION
  token: string
  /** When the Worker seeded or refreshed the token, UTC. */
  refreshed_at: string
  /** Null after seeding: only the first refresh tells the expiry. */
  expires_at: string | null
}

const isInstant = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value))

function parse(text: string): Saved | null {
  let data: Partial<Saved>
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const valid =
    typeof data === 'object' &&
    data !== null &&
    data.version === VERSION &&
    typeof data.token === 'string' &&
    data.token !== '' &&
    isInstant(data.refreshed_at) &&
    (data.expires_at === null || isInstant(data.expires_at))
  return valid ? (data as Saved) : null
}

/** The token of a round, null when there is none, and the warnings for its report. */
export interface RoundToken {
  token: string | null
  warnings: string[]
}

/** How the token module reaches Meta: a client for a given token. */
export type ClientFor = (token: string) => Pick<GraphClient, 'refresh'>

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const SECRET = 'INSTAGRAM_ACCESS_TOKEN'

/** The warning of a round with items due and no token at all, naming the profile's secret. */
export const noTokenWarning = (secret: string = SECRET) =>
  `no Instagram token: ${TOKEN_KEY} is missing and the ${secret} secret is not set (publisher/README.md)`

/** The warning of a round with items due and no token at all. */
export const NO_TOKEN = noTokenWarning()

/**
 * The token to use at `now`, refreshed when it is time. `seed` is the Worker
 * secret, undefined when unset; `secretName` is its name, for the warnings.
 */
export async function roundToken(
  bucket: QueueBucket,
  seed: string | undefined,
  now: Date,
  clientFor: ClientFor,
  secretName: string = SECRET,
): Promise<RoundToken> {
  const fallback = seed === undefined || seed === '' ? null : seed
  let text: string | null
  try {
    text = await readText(bucket, TOKEN_KEY)
  } catch (error) {
    return {
      token: fallback,
      warnings: [`${TOKEN_KEY} could not be read (${message(error)}): the round used the ${secretName} secret`],
    }
  }

  if (text === null) {
    // Reported by the round only when something is due (NO_TOKEN).
    if (fallback === null) return { token: null, warnings: [] }
    // From now on token.json holds the token and the secret no longer counts.
    const warnings = await save(bucket, { version: VERSION, token: fallback, refreshed_at: now.toISOString(), expires_at: null })
    return { token: fallback, warnings }
  }

  const saved = parse(text)
  // Never overwritten: it may hold the only valid token.
  if (saved === null)
    return {
      token: fallback,
      warnings: [`${TOKEN_KEY} is unreadable, left as it is: the round used the ${secretName} secret; fix or delete ${TOKEN_KEY}`],
    }

  const left = saved.expires_at === null ? Infinity : Date.parse(saved.expires_at) - now.getTime()
  // Meta refreshes no expired token: only a new login helps.
  if (left <= 0) return { token: saved.token, warnings: expiryWarnings(saved, now) }
  const due =
    saved.expires_at === null
      ? now.getTime() - Date.parse(saved.refreshed_at) >= REFRESH_SEEDED_AFTER
      : left <= REFRESH_BEFORE_EXPIRY
  if (!due) return { token: saved.token, warnings: expiryWarnings(saved, now) }

  try {
    const { token, expiresIn } = await clientFor(saved.token).refresh()
    const renewed: Saved = {
      version: VERSION,
      token,
      refreshed_at: now.toISOString(),
      expires_at: new Date(now.getTime() + expiresIn * 1000).toISOString(),
    }
    const warnings = await save(bucket, renewed)
    return { token, warnings: [...warnings, ...expiryWarnings(renewed, now)] }
  } catch (error) {
    // GraphError messages are already redacted; redact anything else the same way.
    const why = message(error).replaceAll(saved.token, '[token]')
    return { token: saved.token, warnings: expiryWarnings(saved, now, why) }
  }
}

async function save(bucket: QueueBucket, saved: Saved): Promise<string[]> {
  try {
    await bucket.put(TOKEN_KEY, JSON.stringify(saved, null, 2), { httpMetadata: { contentType: 'application/json' } })
    return []
  } catch (error) {
    return [`${TOKEN_KEY} could not be written (${message(error).replaceAll(saved.token, '[token]')}): retried next round`]
  }
}

/** The failed refresh, if any, and how far the expiry is, one sentence each. */
function expiryWarnings({ expires_at }: Saved, now: Date, failure?: string): string[] {
  const warnings = failure === undefined ? [] : [`token refresh failed, retried next round: ${failure}`]
  if (expires_at === null) return warnings
  const left = Date.parse(expires_at) - now.getTime()
  if (left <= 0) warnings.push(`the token expired on ${expires_at}: log in again (publisher/README.md)`)
  else if (left <= EXPIRY_WARNING) warnings.push(`the token expires on ${expires_at}, within ${EXPIRY_WARNING / DAY} days`)
  else if (failure !== undefined) warnings.push(`the token expires on ${expires_at}`)
  return warnings
}
