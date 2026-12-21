/**
 * The profiles set up inside Studio: what the setup screens send and what
 * `GET /api/setup` answers. No key is ever part of it: the R2 keys stay in
 * the OS credential store (`shared/credentials.ts`).
 */
import type { ReadingSchedule } from '../../../contracts/analytics/follow'

export { DEFAULT_SCHEDULE, isReadingSchedule, type ReadingSchedule } from '../../../contracts/analytics/follow'

/** The reading schedules a profile can choose, in the order Settings lists them, the default first. */
export const READING_SCHEDULE_OPTIONS: readonly { value: ReadingSchedule; label: string }[] = [
  { value: '2-7-28', label: '2, 7 and 28 days' },
  { value: '1-3-7', label: '24 hours, 72 hours and 7 days' },
]

/** The schedule as Settings and the startup log name it. */
export const readingScheduleLabel = (schedule: ReadingSchedule) => READING_SCHEDULE_OPTIONS.find((option) => option.value === schedule)!.label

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

/** The paths the Idea Lake reads and writes, by what they are. */
export type IdeaLakePath =
  | 'vault'
  | 'ideas'
  | 'reelScripts'
  | 'reelScheduled'
  | 'reelPublished'
  | 'carouselScripts'
  | 'carouselScheduled'
  | 'carouselPublished'
  | 'reelTemplate'
  | 'carouselTemplate'

export interface IdeaLakePathInfo {
  key: IdeaLakePath
  /** What the path holds, as Settings names it; a refusal starts with it. */
  label: string
  /** A folder or a Markdown file. */
  kind: 'folder' | 'file'
  /** The environment setting that gives it in an environment setup, and that a profile made in Studio is read with. */
  variable: string
}

/** Every Idea Lake path, in the order Settings lists them. */
export const IDEA_LAKE_PATHS: readonly IdeaLakePathInfo[] = [
  { key: 'vault', label: 'Vault', kind: 'folder', variable: 'STUDIO_IDEAS_VAULT' },
  { key: 'ideas', label: 'Ideas', kind: 'folder', variable: 'STUDIO_IDEAS' },
  { key: 'reelScripts', label: 'Reel scripts', kind: 'folder', variable: 'STUDIO_IDEAS_REEL_SCRIPTS' },
  { key: 'reelScheduled', label: 'Scheduled reel scripts', kind: 'folder', variable: 'STUDIO_IDEAS_REEL_SCHEDULED' },
  { key: 'reelPublished', label: 'Published reel scripts', kind: 'folder', variable: 'STUDIO_IDEAS_REEL_PUBLISHED' },
  { key: 'carouselScripts', label: 'Carousel scripts', kind: 'folder', variable: 'STUDIO_IDEAS_CAROUSEL_SCRIPTS' },
  { key: 'carouselScheduled', label: 'Scheduled carousel scripts', kind: 'folder', variable: 'STUDIO_IDEAS_CAROUSEL_SCHEDULED' },
  { key: 'carouselPublished', label: 'Published carousel scripts', kind: 'folder', variable: 'STUDIO_IDEAS_CAROUSEL_PUBLISHED' },
  { key: 'reelTemplate', label: 'Reel template', kind: 'file', variable: 'STUDIO_IDEAS_REEL_TEMPLATE' },
  { key: 'carouselTemplate', label: 'Carousel template', kind: 'file', variable: 'STUDIO_IDEAS_CAROUSEL_TEMPLATE' },
]

/** A profile's Idea Lake paths: absolute, a path left out when it is not set. */
export type IdeaLakePaths = Partial<Record<IdeaLakePath, string>>

/** What `GET /api/p/<profile>/ideas/paths` answers. */
export interface IdeaLakePathsState {
  paths: IdeaLakePaths
}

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
  /** The paths the Idea Lake reads and writes; absent or empty until they are set. */
  ideaLake?: IdeaLakePaths
  /**
   * When the Insights collector reads the published posts (contracts/analytics):
   * `2-7-28` days, or `1-3-7` (24 hours, 72 hours and 7 days). A profile
   * saved before schedules existed gets `DEFAULT_SCHEDULE`.
   */
  readingSchedule?: ReadingSchedule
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
  /**
   * The Idea Lake paths of the `STUDIO_IDEAS` / `STUDIO_IDEAS_*` settings
   * Studio was started with, absolute: the form of a profile kept by Studio
   * that has no Idea Lake paths is prefilled with them. `{}` without them.
   */
  ideaLakeDefaults?: IdeaLakePaths
}
