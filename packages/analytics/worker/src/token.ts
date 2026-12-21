// The publisher's token.json, read only: the collector never seeds,
// refreshes or writes it, and no message it returns holds the token.
// The publisher keeps it fresh (contracts/queue/README.md).
import { readText, type AnalyticsBucket } from './bucket'

export const TOKEN_KEY = 'token.json'

export type TokenRead = { ok: true; token: string } | { ok: false; problem: string }

/** The token of the profile's bucket at `now`, or why there is none to use. */
export async function readToken(bucket: AnalyticsBucket, now: Date): Promise<TokenRead> {
  const text = await readText(bucket, TOKEN_KEY)
  if (text === null) return { ok: false, problem: 'no token.json yet: waiting for the publisher to seed it' }
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { ok: false, problem: 'token.json is not valid JSON' }
  }
  const file = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  if (file.version !== 1) return { ok: false, problem: `token.json has an unknown version ${JSON.stringify(file.version)}` }
  if (typeof file.token !== 'string' || file.token === '') return { ok: false, problem: 'token.json holds no token' }
  if (typeof file.expires_at === 'string' && Date.parse(file.expires_at) <= now.getTime())
    return { ok: false, problem: 'the token in token.json has expired: log in again (publisher/README.md)' }
  return { ok: true, token: file.token }
}
