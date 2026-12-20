import type { FolderListing, ProfileInput, ProjectDetection, SetupState } from '../../shared/setup'

/** The answer of a setup route: its data, or the error Studio gave. */
export type Answer<T> = { ok: true; data: T } | { ok: false; error: string }

async function send<T>(path: string, body?: unknown): Promise<Answer<T>> {
  try {
    const response = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const data = await response.json().catch(() => ({}))
    if (response.ok) return { ok: true, data: data as T }
    return { ok: false, error: typeof data?.error === 'string' ? data.error : 'Studio could not do that.' }
  } catch {
    return { ok: false, error: 'Studio did not answer.' }
  }
}

/** The profiles kept by Studio, or undefined when this Studio has no setup routes (an older server). */
export async function loadSetup(): Promise<SetupState | undefined> {
  const answer = await send<SetupState>('/api/setup')
  return answer.ok && (answer.data.managed === 'studio' || answer.data.managed === 'env') && Array.isArray(answer.data.profiles) ? answer.data : undefined
}

export const listFolders = (path?: string, typed = false) => send<FolderListing>('/api/setup/folders', { ...(path && { path }), typed })
export const detectProject = (path: string) => send<ProjectDetection>('/api/setup/detect', { path })
export const addProfile = (profile: ProfileInput) => send<SetupState & { saved: string }>('/api/setup/profiles', profile)
export const updateProfile = (id: string, profile: ProfileInput) => send<SetupState & { saved: string }>(`/api/setup/profiles/${encodeURIComponent(id)}`, profile)
export const removeProfile = (id: string) => send<SetupState>(`/api/setup/profiles/${encodeURIComponent(id)}/remove`, {})

/** The Cloudflare pages behind each queue field, opened in a new tab. */
export const CLOUDFLARE = {
  /** Workers & Pages shows the Account ID under Account Details (developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/). */
  accountId: 'https://dash.cloudflare.com/?to=/:account/workers-and-pages',
  accountIdDocs: 'https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/',
  /** R2: the buckets, and each bucket's public address under its Settings. */
  buckets: 'https://dash.cloudflare.com/?to=/:account/r2/overview',
  publicBucketDocs: 'https://developers.cloudflare.com/r2/buckets/public-buckets/',
}
