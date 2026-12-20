import { reactive } from 'vue'
import type { ProfileSummary } from '../../shared/calendar'

/**
 * The profile open in this page: where its API answers and its time zone.
 * The shell sets the API when the profile changes (and remounts the area, so
 * nothing of the previous profile stays on screen); Publishing sets the time
 * zone from the calendar it loads.
 */
export const activeProfile = reactive<{ apiBase: string; timeZone?: string; id?: string }>({ apiBase: '/api' })

/** The URL of an API route (`/api/calendar`) for the open profile. */
export const api = (path: string): string => activeProfile.apiBase + path.slice('/api'.length)

const STORED = 'studio:profile'

/** Where the open profile is edited in Settings (`/settings?edit=<id>`); the list of profiles without one. */
export const profileSettingsUrl = (): string => (activeProfile.id ? `/settings?edit=${encodeURIComponent(activeProfile.id)}` : '/settings')

/** The profiles of this Studio, or none when the server cannot list them (one profile, as before). */
export async function loadProfiles(): Promise<ProfileSummary[]> {
  try {
    const response = await fetch('/api/profiles')
    const list = response.ok ? (await response.json()).profiles : undefined
    return Array.isArray(list) ? list.filter((entry): entry is ProfileSummary => typeof entry?.id === 'string' && typeof entry?.label === 'string') : []
  } catch {
    return []
  }
}

/** The profile to open: the one chosen last time, if it is still there, else the first. */
export function storedProfile(profiles: ProfileSummary[]): string | undefined {
  let stored: string | null = null
  try {
    stored = localStorage.getItem(STORED)
  } catch {
    // Without storage the first profile opens.
  }
  return profiles.find((profile) => profile.id === stored)?.id ?? profiles[0]?.id
}

/** Open a profile: its API, remembered for the next visit. A single profile keeps the routes without prefix. */
export function openProfile(id: string | undefined, profiles: ProfileSummary[]): void {
  activeProfile.apiBase = id !== undefined && profiles.length > 1 ? `/api/p/${encodeURIComponent(id)}` : '/api'
  activeProfile.timeZone = undefined
  activeProfile.id = id
  if (id === undefined) return
  try {
    localStorage.setItem(STORED, id)
  } catch {
    // Without storage the choice lasts until the page reloads.
  }
}
