// The publisher's Instagram token, token.json in the private bucket
// (schema/token.schema.json). The publisher writes it; a reader that only
// uses the token (the analytics collector) checks it here. No reason ever
// holds the token. Plain TypeScript, no imports outside this folder.

export const TOKEN_KEY = 'token.json'
export const TOKEN_VERSION = 1

export interface TokenFile {
  version: typeof TOKEN_VERSION
  token: string
  /** When the publisher seeded or last refreshed the token, UTC. */
  refreshed_at: string
  /** When the token expires; null after seeding. */
  expires_at: string | null
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isDateTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))

/** The token file in `text`, checked against the whole schema, or why it is refused (a reason never holds the token). */
export function readTokenFile(text: string): { ok: true; file: TokenFile } | { ok: false; reason: string } {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'is not valid JSON' }
  }
  if (!isObject(body)) return { ok: false, reason: 'is not an object' }
  if (body.version !== TOKEN_VERSION) return { ok: false, reason: `has an unknown version ${JSON.stringify(body.version)}` }
  if (typeof body.token !== 'string' || body.token === '') return { ok: false, reason: 'holds no token' }
  if (!isDateTime(body.refreshed_at)) return { ok: false, reason: 'has no `refreshed_at` moment' }
  if (body.expires_at !== null && !isDateTime(body.expires_at)) return { ok: false, reason: 'has no `expires_at` moment or null' }
  return { ok: true, file: body as unknown as TokenFile }
}
