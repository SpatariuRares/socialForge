import { api } from '../../shell/profile'
/** POST a JSON body to a Studio route; the answer's JSON, `{}` when it has none. */
export async function postJson(path: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  // The route of the open profile: `/api/plan` is `/api/p/<profile>/plan` with several profiles.
  return postTo(api(path), body)
}

/** POST a JSON body to this exact URL. */
export async function postTo(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { ok: response.ok, data: await response.json().catch(() => ({})) }
}

/** The strings of a list from an answer, nothing for anything else. */
export const stringList = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [])
