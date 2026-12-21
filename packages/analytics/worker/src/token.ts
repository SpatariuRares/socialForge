// The publisher's token.json, read only: the collector never seeds,
// refreshes or writes it, and no message it returns holds the token.
// The publisher keeps it fresh; its shape is the queue contract's
// (contracts/queue/token.ts).
import { readTokenFile, TOKEN_KEY } from '../../../../contracts/queue/token'
import { readText, type AnalyticsBucket } from './bucket'

export type TokenRead = { ok: true; token: string } | { ok: false; problem: string }

/** The token of the profile's bucket at `now`, or why there is none to use. */
export async function readToken(bucket: AnalyticsBucket, now: Date): Promise<TokenRead> {
  const text = await readText(bucket, TOKEN_KEY)
  if (text === null) return { ok: false, problem: `no ${TOKEN_KEY} yet: waiting for the publisher to seed it` }
  const read = readTokenFile(text)
  if (!read.ok) return { ok: false, problem: `${TOKEN_KEY} ${read.reason}` }
  const { file } = read
  if (file.expires_at !== null && Date.parse(file.expires_at) <= now.getTime())
    return { ok: false, problem: `the token in ${TOKEN_KEY} has expired: log in again (publisher/README.md)` }
  return { ok: true, token: file.token }
}
