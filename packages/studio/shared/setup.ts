/**
 * The profiles set up inside Studio: what the setup screens send and what
 * `GET /api/setup` answers. No key is ever part of it: the R2 keys stay in
 * the OS credential store (`shared/credentials.ts`).
 */

/** The folders of a project Studio reads, by what they hold. */
export type FolderRole =
  | 'content'
  | 'renders'
  | 'reelScheduled'
  | 'carouselScheduled'
  | 'reelDrafts'
  | 'carouselDrafts'
  | 'reelPublished'
  | 'carouselPublished'

export interface FolderRoleInfo {
  role: FolderRole
  /** What the folder holds, as the setup screen names it. */
  label: string
  /** Where a ReelForge project keeps it, relative to the project folder. */
  usual: string
}

/** Every folder role, in the order the setup screen lists them, with where ReelForge puts it. */
export const FOLDER_ROLES: readonly FolderRoleInfo[] = [
  { role: 'content', label: 'Posts', usual: 'content' },
  { role: 'renders', label: 'ReelForge renders, briefs and batch plans', usual: '.reelforge-renders' },
  { role: 'reelScheduled', label: 'Scheduled reels', usual: 'out/reel/programmati' },
  { role: 'carouselScheduled', label: 'Scheduled carousels', usual: 'out/caroselli/programmati' },
  { role: 'reelDrafts', label: 'Draft reels', usual: 'out/reel/bozze' },
  { role: 'carouselDrafts', label: 'Draft carousels', usual: 'out/caroselli/bozze' },
  { role: 'reelPublished', label: 'Published reels', usual: 'out/reel/pubblicati' },
  { role: 'carouselPublished', label: 'Published carousels', usual: 'out/caroselli/pubblicati' },
]

/** A profile's folders: absolute paths, a role left out when the project has none. */
export type ProfileFolders = Partial<Record<FolderRole, string>>

/** Where a profile's queue lives on Cloudflare R2. None of it is secret. */
export interface ProfileQueue {
  /** The Cloudflare account id, 32 hexadecimal characters. */
  accountId: string
  /** The private bucket holding the queue. */
  privateBucket: string
  /** The public bucket holding the media Instagram downloads. */
  publicBucket: string
  /** The https address the public bucket is served at. */
  publicUrl: string
}

/** What the setup form sends for a profile. */
export interface ProfileInput {
  /** The Instagram handle, without `@`. */
  handle: string
  /** The IANA time zone the profile's days are counted in. */
  timeZone: string
  /** The project folder, absolute. */
  project: string
  folders: ProfileFolders
  /** Absent until the queue is set up. */
  queue?: ProfileQueue
  /**
   * The times of day posts are published at, `HH:MM`, sorted: the slots
   * Publish suggests and the default time of a planned post. A profile
   * without them (one saved before they existed) gets `DEFAULT_PUBLISH_TIMES`.
   */
  publishTimes?: string[]
}

/** The publish times of a new profile, and of one saved before they existed. */
/**
 * Why a public media address cannot be used, undefined when it can: R2's S3
 * API address answers only signed requests, so Instagram cannot download
 * the media from it.
 */
export function publicUrlProblem(url: string): string | undefined {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return undefined
  }
  return host === 'r2.cloudflarestorage.com' || host.endsWith('.r2.cloudflarestorage.com')
    ? "The public media address is R2's S3 API address (r2.cloudflarestorage.com), which needs keys: Instagram cannot download from it. Use the media bucket's public address: its custom domain or its r2.dev address, under Settings, Public access of the bucket in R2."
    : undefined
}

export const DEFAULT_PUBLISH_TIMES = ['12:30', '18:30']

/** A profile as Studio keeps it: its input and the id that names it in URLs and in the credential store. */
export interface StoredProfile extends ProfileInput {
  id: string
}

/** What `POST /api/setup/detect` finds in a project folder. */
export interface ProjectDetection {
  project: string
  folders: ProfileFolders
}

/** What `POST /api/setup/folders` lists: the folders inside one folder. */
export interface FolderListing {
  path: string
  /** The folder above, absent at the home folder. */
  parent?: string
  home: string
  /** `project`: the folder looks like a ReelForge project (`content/` or `reelforge.toml`). */
  folders: { name: string; path: string; project: boolean }[]
}

/** What `GET /api/setup` answers. */
export interface SetupState {
  /** `studio`: profiles are set up here. `env`: they come from environment settings and are edited there. */
  managed: 'studio' | 'env'
  /** The file the profiles are kept in, when Studio keeps them. */
  file?: string
  profiles: StoredProfile[]
  /** The time zone of this machine, the default of a new profile. */
  timeZone: string
}
