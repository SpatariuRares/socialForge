// The Insights client (Instagram API with Instagram Login). GET calls carry
// the token in the query: it only ever goes to graph.instagram.com, and every
// error message goes through `redact`. Errors are structured (status, code,
// subcode) so a caller can tell a refused metric, the token, a permission and
// a rate limit apart.
// https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights

export const GRAPH_API = 'https://graph.instagram.com/v27.0'
const ORIGIN = new URL(GRAPH_API).origin

/** An API or network failure, with Meta's message and codes and without the token. */
export class InsightsError extends Error {
  override name = 'InsightsError'
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: number,
    readonly subcode?: number,
    readonly usage?: Usage,
  ) {
    super(message)
  }
}

/** `text` with every form of `token` (raw, URL-encoded, form-encoded) replaced. */
export function redact(text: string, token: string): string {
  if (token === '') return text
  const forms = new Set([token, encodeURIComponent(token), new URLSearchParams({ t: token }).toString().slice(2)])
  let safe = text
  for (const form of forms) safe = safe.replaceAll(form, '[token]')
  return safe
}

/**
 * The rate-limit usage Instagram reports in the answer's headers
 * (X-App-Usage, X-Business-Use-Case-Usage): the highest percentage of any
 * limit, and Meta's estimate of the minutes until access is regained.
 * https://developers.facebook.com/docs/graph-api/overview/rate-limiting/
 */
export interface Usage {
  percent: number
  regainMinutes?: number
}

/** The usage of `headers`, undefined when Instagram sent none. */
export function readUsage(headers: Headers): Usage | undefined {
  const parse = (name: string): unknown => {
    const value = headers.get(name)
    if (value === null) return undefined
    try {
      return JSON.parse(value)
    } catch {
      return undefined
    }
  }
  const entries: Record<string, unknown>[] = []
  const app = parse('x-app-usage')
  if (typeof app === 'object' && app !== null) entries.push(app as Record<string, unknown>)
  const business = parse('x-business-use-case-usage')
  if (typeof business === 'object' && business !== null)
    for (const list of Object.values(business)) if (Array.isArray(list)) entries.push(...list.filter((item) => typeof item === 'object' && item !== null))
  if (entries.length === 0) return undefined
  const numbers = (field: string) => entries.map((entry) => entry[field]).filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  const percent = Math.max(0, ...['call_count', 'total_time', 'total_cputime'].flatMap(numbers))
  const regain = numbers('estimated_time_to_regain_access')
  return { percent, ...(regain.length > 0 && { regainMinutes: Math.max(...regain) }) }
}

type MetaError = { message?: unknown; code?: unknown; error_subcode?: unknown }
type InsightsBody = { data?: unknown; error?: MetaError }

/** The lifetime value of each metric Instagram answered; a metric it left out is not a key. */
export type MetricValues = Record<string, number>

export type InsightsClient = ReturnType<typeof insightsClient>

export function insightsClient(token: string, fetcher: typeof fetch) {
  const fail = (message: string, status?: number, code?: number, subcode?: number, usage?: Usage): never => {
    throw new InsightsError(redact(message, token), status, code, subcode, usage)
  }
  /** The usage reported by the last answer. */
  let lastUsage: Usage | undefined

  /** The lifetime totals of `metrics` for the media `mediaId`. */
  async function media(mediaId: string, metrics: readonly string[]): Promise<MetricValues> {
    const url = new URL(`${GRAPH_API}/${encodeURIComponent(mediaId)}/insights`)
    if (url.origin !== ORIGIN) fail(`unexpected host ${url.origin}, request not sent`)
    url.searchParams.set('metric', metrics.join(','))
    url.searchParams.set('access_token', token)
    let response: Response
    lastUsage = undefined
    try {
      response = await fetcher(url, { method: 'GET' })
    } catch (error) {
      return fail(`network: ${error instanceof Error ? error.message : String(error)}`)
    }
    lastUsage = readUsage(response.headers)
    const body = (await response.json().catch(() => null)) as InsightsBody | null
    if (!response.ok || body === null || body.error !== undefined) {
      const { message, code, error_subcode } = body?.error ?? {}
      const numeric = (value: unknown) => (typeof value === 'number' ? value : undefined)
      const parts = [
        `${response.status}: ${typeof message === 'string' ? message : 'no error message'}`,
        numeric(code) === undefined ? '' : `code ${code}`,
        numeric(error_subcode) === undefined ? '' : `subcode ${error_subcode}`,
      ]
      return fail(parts.filter(Boolean).join(', '), response.status, numeric(code), numeric(error_subcode), lastUsage)
    }
    const values: MetricValues = {}
    for (const entry of Array.isArray(body.data) ? body.data : []) {
      const { name, values: list } = (entry ?? {}) as { name?: unknown; values?: unknown }
      const value = Array.isArray(list) ? (list[0] as { value?: unknown } | undefined)?.value : undefined
      if (typeof name === 'string' && typeof value === 'number' && Number.isFinite(value)) values[name] = value
    }
    return values
  }

  return { media, usage: () => lastUsage }
}
