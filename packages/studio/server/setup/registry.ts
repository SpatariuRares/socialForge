/**
 * The profiles set up inside Studio, served while it runs: added, edited and
 * removed from Settings with no restart. Each change is checked by building
 * the profile's Publishing first; a profile that cannot be built is refused
 * and the file is left as it was. Removing a profile forgets its R2 keys.
 *
 * The credential store is opened the first time a profile queues on R2, so
 * a Studio without a queue never asks the system for one.
 */
import type { ProfileSource, StudioProfile } from '../app'
import { connectProfile, profileQueuesOnR2 } from '../credentials/connection'
import type { OpenedStore } from '../credentials/store'
import { secretName } from '../profiles'
import { voiceKey } from '../voice/service'
import { composePublishing } from '../publishing/compose'
import type { R2StoreOptions } from '../publishing/scheduling/r2Store'
import type { IdeaLakePaths, SetupState, StoredProfile } from '../../shared/setup'
import { ideaLakeFromEnv } from './ideaLake'
import { profileId, readProfileFile, settingsOf, validateProfile, writeProfileFile } from './profileFile'

export interface SetupOutcome {
  status: number
  body: (SetupState & { saved?: string }) | { error: string }
}

export interface ProfileRegistry extends ProfileSource {
  state(): SetupState
  add(input: unknown): Promise<SetupOutcome>
  update(id: string, input: unknown): Promise<SetupOutcome>
  remove(id: string): Promise<SetupOutcome>
  /** What each profile reads and writes, for the startup log. */
  describe(): { label: string; lines: string[] }[]
}

export interface RegistryOptions {
  /** The profiles file, in the app data folder. */
  file: string
  /** Open the OS credential store; called once, the first time a profile needs it. */
  openStore: () => Promise<OpenedStore>
  /** Where one session's secrets come from: `STUDIO_R2_ACCESS_KEY_ID_<ID>` and the like. */
  env: NodeJS.ProcessEnv
  /** How Studio reaches R2 (tests pass a simulated S3 API). */
  r2?: R2StoreOptions
  /** This machine's time zone, the default of a new profile. */
  timeZone?: string
  /** The Idea Lake paths of the ideas settings Studio was started with, offered to prefill a profile's (`SetupState.ideaLakeDefaults`). */
  ideaLakeDefaults?: IdeaLakePaths
}

const SESSION_SECRETS = ['STUDIO_R2_ACCESS_KEY_ID', 'STUDIO_R2_SECRET_ACCESS_KEY', 'STUDIO_INSTAGRAM_TOKEN']
const NO_STORE: OpenedStore = { available: false, name: 'credential store', reason: 'no profile queues on R2' }

export async function openProfileRegistry(options: RegistryOptions): Promise<ProfileRegistry> {
  const { file } = options
  const timeZone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  let opening: Promise<OpenedStore> | undefined
  const storeFor = (profile: StoredProfile) => (profile.queue ? (opening ??= options.openStore()) : Promise.resolve(NO_STORE))

  let stored = await readProfileFile(file)
  const runtimes = new Map<string, StudioProfile>()
  const described = new Map<string, string[]>()
  const listeners: (() => void)[] = []

  /** The profile served: its Publishing and its keys. Throws when its settings cannot be used. */
  async function build(profile: StoredProfile): Promise<StudioProfile> {
    const { id } = profile
    const env = settingsOf(profile)
    for (const name of SESSION_SECRETS) {
      const value = options.env[secretName(name, id)]
      if (value !== undefined) env[name] = value
    }
    const keyVariables = [secretName('STUDIO_R2_ACCESS_KEY_ID', id), secretName('STUDIO_R2_SECRET_ACCESS_KEY', id)] as [string, string]
    const connected = await connectProfile({
      profile: id,
      env,
      store: profileQueuesOnR2(env) ? await storeFor(profile) : NO_STORE,
      keyVariables,
      compose: (settings) => composePublishing(settings, profile.project, `/api/p/${id}`, options.r2),
      r2: options.r2,
    })
    described.set(id, connected.describe)
    const ideaLake = await ideaLakeFromEnv(env, profile.project)
    return { id, label: `@${profile.handle}`, voiceKey: voiceKey(id, profile.handle, profile.project),
      publishing: connected.publishing, credentials: connected.credentials, ideaLake }
  }

  /** A profile whose settings fail at startup (a folder moved) is still listed, with why, to be fixed in Settings. */
  async function buildOrExplain(profile: StoredProfile): Promise<StudioProfile> {
    try {
      return await build(profile)
    } catch (error) {
      const problem = (error as Error).message
      described.set(profile.id, [`Cannot be read: ${problem}. Fix it in Settings`])
      return { id: profile.id, label: `@${profile.handle}`, voiceKey: voiceKey(profile.id, profile.handle, profile.project),
        problem, publishing: (await composePublishing({ STUDIO_TIMEZONE: profile.timeZone }, profile.project)).options }
    }
  }

  for (const profile of stored) runtimes.set(profile.id, await buildOrExplain(profile))

  const ideaLakeDefaults = { ...options.ideaLakeDefaults }
  const state = (): SetupState => ({ managed: 'studio', file, profiles: stored.map((profile) => ({ ...profile })), timeZone, ideaLakeDefaults })
  const changed = () => {
    for (const listener of listeners) listener()
  }
  const ok = (saved?: string): SetupOutcome => ({ status: 200, body: { ...state(), ...(saved && { saved }) } })
  const refuse = (status: number, error: string): SetupOutcome => ({ status, body: { error } })

  let queue: Promise<unknown> = Promise.resolve()
  /** One change at a time. */
  const serial = (task: () => Promise<SetupOutcome>): Promise<SetupOutcome> => {
    const next = queue.then(task, task)
    queue = next.catch(() => undefined)
    return next
  }

  /** Check, build and keep one profile; `id` is its id, new or kept. */
  async function keep(id: string, input: unknown, next: (profile: StoredProfile) => StoredProfile[]): Promise<SetupOutcome> {
    let profile: StoredProfile
    let runtime: StudioProfile
    try {
      profile = { id, ...(await validateProfile(input)) }
    } catch (error) {
      return refuse(422, (error as Error).message)
    }
    const taken = stored.find((other) => other.id !== id && other.handle.toLowerCase() === profile.handle.toLowerCase())
    if (taken) return refuse(409, `There is already a profile for @${profile.handle}`)
    // Two profiles on one project would queue the same posts on two accounts.
    const sharing = stored.find((other) => other.id !== id && other.project === profile.project)
    if (sharing) return refuse(409, `@${sharing.handle} already uses the project folder ${profile.project}`)
    try {
      runtime = await build(profile)
    } catch (error) {
      return refuse(422, (error as Error).message)
    }
    const list = next(profile)
    try {
      await writeProfileFile(file, list)
    } catch {
      return refuse(500, `Could not write the profiles file ${file}`)
    }
    stored = list
    runtimes.set(id, runtime)
    changed()
    return ok(id)
  }

  return {
    list: () => stored.map((profile) => runtimes.get(profile.id)!),
    onChange: (listener) => void listeners.push(listener),
    state,
    describe: () => stored.map((profile) => ({ label: `@${profile.handle}`, lines: described.get(profile.id) ?? [] })),

    add: (input) =>
      serial(() => {
        const handle = typeof (input as { handle?: unknown })?.handle === 'string' ? (input as { handle: string }).handle.trim().replace(/^@/, '') : ''
        const id = profileId(handle, stored.map((profile) => profile.id))
        return keep(id, input, (profile) => [...stored, profile])
      }),

    update: (id, input) =>
      serial(async () => {
        const before = stored.find((profile) => profile.id === id)
        if (!before) return refuse(404, 'No such profile')
        const outcome = await keep(id, input, (profile) => stored.map((other) => (other.id === id ? profile : other)))
        // The queue was taken off: its keys have nothing left to open.
        if (outcome.status === 200 && before.queue && !stored.find((profile) => profile.id === id)?.queue) {
          const store = await storeFor(before)
          if (store.available) await store.store.remove(id).catch(() => undefined)
        }
        return outcome
      }),

    remove: (id) =>
      serial(async () => {
        const profile = stored.find((other) => other.id === id)
        if (!profile) return refuse(404, 'No such profile')
        if (profile.queue) {
          const store = await storeFor(profile)
          if (store.available) {
            try {
              await store.store.remove(id)
            } catch {
              return refuse(503, `Could not remove the keys of @${profile.handle} from the ${store.store.name}: the profile was kept`)
            }
          }
        }
        const list = stored.filter((other) => other.id !== id)
        try {
          await writeProfileFile(file, list)
        } catch {
          return refuse(500, `Could not write the profiles file ${file}`)
        }
        stored = list
        runtimes.delete(id)
        described.delete(id)
        changed()
        return ok()
      }),
  }
}
