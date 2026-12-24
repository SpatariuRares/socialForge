/**
 * Studio from its environment: the profiles set up inside Studio, kept in the
 * app data folder (`server/setup/`), none on a first run, so the web app
 * opens setup. Environment settings (`STUDIO_PROFILES`, or `STUDIO_*` for one
 * profile) override them, for tests, CI and the old launchers: those profiles
 * are read once and edited where they are set.
 */
import type { Server } from 'node:http'
import { join, resolve } from 'node:path'
import { createStudioServer, type StudioProfile } from './app'
import { connectProfile, profileQueuesOnR2 } from './credentials/connection'
import type { OpenedStore } from './credentials/store'
import { envManaged, profilesFromEnv, secretName } from './profiles'
import { composePublishing } from './publishing/compose'
import type { R2StoreOptions } from './publishing/scheduling/r2Store'
import { appDataDir } from './setup/appData'
import { openProfileRegistry } from './setup/registry'
import { ideaLakeFromEnv } from './setup/ideaLake'
import { envSetup, setupRoutes } from './setup/routes'
import { createVoices, voiceKey, type VoiceEngine } from './voice/service'
import { localVoiceEngine } from './voice/engine'

export interface StudioStartOptions {
  env: NodeJS.ProcessEnv
  /** Where relative paths of environment settings resolve. */
  cwd: string
  staticDir: string
  voiceEngine?: VoiceEngine
  /** Open the OS credential store, only when a profile queues on R2. */
  openStore: () => Promise<OpenedStore>
  /** The top of the folder picker; the user's home by default. */
  home?: string
  r2?: R2StoreOptions
}

export interface StartedStudio {
  server: Server
  /** Where the profiles come from, for the startup log. */
  source: string
  describe(): { label: string; lines: string[] }[]
  /** Whether a profile edits its project, so Studio drains edits before it stops. */
  edits(): boolean
}

/** Build Studio. Throws, with a message for the owner, on environment settings it cannot use. */
export async function startStudio(options: StudioStartOptions): Promise<StartedStudio> {
  const { env, cwd, staticDir } = options
  const voices = createVoices(join(appDataDir(env), 'voices'), options.voiceEngine ?? localVoiceEngine(env.VOICE_CLONE_PACKAGE))
  if (!envManaged(env)) {
    const file = join(appDataDir(env), 'profiles.json')
    // The ideas settings alone set no profile up: they prefill the Idea Lake paths in Settings.
    const registry = await openProfileRegistry({ file, openStore: options.openStore, env, r2: options.r2, ideaLakeDefaults: await ideaLakeFromEnv(env, cwd) })
    const server = createStudioServer({ staticDir, profiles: registry, voices, routes: [setupRoutes(registry, { home: options.home })] })
    return {
      server,
      source: `Profiles from ${file}${registry.list().length === 0 ? ' (none yet: open Studio to set one up)' : ''}`,
      describe: () => registry.describe(),
      edits: () => registry.list().some((profile) => profile.publishing.planning),
    }
  }

  const configs = profilesFromEnv(env, cwd)
  const single = configs.length === 1
  const store: OpenedStore = configs.some((config) => profileQueuesOnR2(config.env))
    ? await options.openStore()
    : { available: false, name: 'credential store', reason: 'no profile queues on R2' }
  const profiles: StudioProfile[] = []
  const described: { label: string; lines: string[] }[] = []
  for (const config of configs) {
    // A single profile keeps today's unprefixed URLs; with several, each points at its own API.
    const apiBase = single ? '/api' : `/api/p/${config.id}`
    const keyVariables = (['STUDIO_R2_ACCESS_KEY_ID', 'STUDIO_R2_SECRET_ACCESS_KEY'] as const).map((name) =>
      single ? name : secretName(name, config.id),
    ) as [string, string]
    try {
      const { publishing, describe, credentials } = await connectProfile({
        profile: config.id,
        env: config.env,
        store,
        keyVariables,
        compose: (settings) => composePublishing(settings, config.cwd, apiBase, options.r2),
        r2: options.r2,
      })
      const account = config.env.STUDIO_INSTAGRAM_ACCOUNT?.trim().replace(/^@/, '') || config.label
      const project = resolve(config.cwd, config.env.STUDIO_CONTENT?.trim() || '.')
      profiles.push({ id: config.id, label: config.label, publishing, credentials, ideaLake: await ideaLakeFromEnv(config.env, config.cwd),
        voiceKey: voiceKey(config.id, account, project) })
      described.push({ label: config.label, lines: describe })
    } catch (error) {
      throw new Error(single ? (error as Error).message : `profile ${config.id}: ${(error as Error).message}`)
    }
  }
  const server = createStudioServer({ staticDir, profiles, voices, routes: [setupRoutes(envSetup(), { home: options.home })] })
  return {
    server,
    source: env.STUDIO_PROFILES?.trim() ? `Profiles from STUDIO_PROFILES (${env.STUDIO_PROFILES.trim()})` : 'One profile from the STUDIO_* environment settings',
    describe: () => described,
    edits: () => profiles.some((profile) => profile.publishing.planning),
  }
}
