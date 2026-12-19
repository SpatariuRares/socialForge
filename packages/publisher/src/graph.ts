// The Instagram Graph API client (Instagram API with Instagram Login). GET calls
// carry the token in the query, POST calls in a form body. The token never
// leaves this module: every error message goes through `redact`, and errors
// carry no `cause` that could hold a request URL.
//
// Versions: https://developers.facebook.com/docs/graph-api/changelog
// Refresh:  https://developers.facebook.com/docs/instagram-platform/reference/refresh_access_token

export const GRAPH_API = 'https://graph.instagram.com/v27.0'
/** The refresh endpoint has no version in its path. */
const REFRESH = 'https://graph.instagram.com/refresh_access_token'
const ORIGIN = new URL(GRAPH_API).origin

/** An API or network failure, with Meta's message and without the token. */
export class GraphError extends Error {
  override name = 'GraphError'
}

type MetaError = { message?: unknown; code?: unknown; error_subcode?: unknown }
export type GraphBody = Record<string, unknown> & { error?: MetaError }

/** `text` with every form of `token` (raw, URL-encoded, form-encoded) replaced. */
export function redact(text: string, token: string): string {
  if (token === '') return text
  const forms = new Set([token, encodeURIComponent(token), new URLSearchParams({ t: token }).toString().slice(2)])
  let safe = text
  for (const form of forms) safe = safe.replaceAll(form, '[token]')
  return safe
}

export type GraphClient = ReturnType<typeof graphClient>

/** A client that calls the API with `token`, through `fetch` (the Worker's by default). */
export function graphClient(token: string, fetcher: typeof fetch = fetch) {
  const fail = (text: string): never => {
    throw new GraphError(redact(text, token))
  }

  async function call(method: 'GET' | 'POST', target: string, params: Record<string, string>) {
    const url = new URL(target.startsWith('https://') ? target : GRAPH_API + target)
    // A next-page link comes from Meta: the token only ever goes to Instagram.
    if (url.origin !== ORIGIN) fail(`unexpected host ${url.origin}, request not sent`)
    const all = { ...params, access_token: token }
    const init: RequestInit = { method }
    if (method === 'GET') for (const [key, value] of Object.entries(all)) url.searchParams.set(key, value)
    else init.body = new URLSearchParams(all)

    let response: Response
    try {
      response = await fetcher(url, init)
    } catch (error) {
      return fail(`network: ${error instanceof Error ? error.message : String(error)}`)
    }
    const body = (await response.json().catch(() => null)) as GraphBody | null
    if (!response.ok || body === null || body.error !== undefined) {
      const { message, code, error_subcode } = body?.error ?? {}
      const parts = [
        `${response.status}: ${typeof message === 'string' ? message : 'no error message'}`,
        typeof code === 'number' ? `code ${code}` : '',
        typeof error_subcode === 'number' ? `subcode ${error_subcode}` : '',
      ]
      return fail(parts.filter(Boolean).join(', '))
    }
    return body
  }

  return {
    get: (path: string, params: Record<string, string> = {}) => call('GET', path, params),
    post: (path: string, params: Record<string, string> = {}) => call('POST', path, params),

    /**
     * A new long-lived token, valid 60 days from now. Meta refreshes only a
     * token at least 24 hours old and not expired.
     */
    async refresh(): Promise<{ token: string; expiresIn: number }> {
      const body = await call('GET', REFRESH, { grant_type: 'ig_refresh_token' })
      const { access_token, expires_in } = body
      if (typeof access_token !== 'string' || access_token === '' || typeof expires_in !== 'number' || expires_in <= 0)
        return fail('the refresh answer has no token or no expiry')
      return { token: access_token, expiresIn: expires_in }
    },
  }
}
