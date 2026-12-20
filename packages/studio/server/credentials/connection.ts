/**
 * A profile's connection to its R2 buckets: where its access keys come from,
 * and its Publishing built again when they change.
 *
 * Keys come, in this order, from the environment (`STUDIO_R2_ACCESS_KEY_ID`
 * and `STUDIO_R2_SECRET_ACCESS_KEY`, suffixed with the profile id when there
 * are several), for this session only; then from the OS credential store;
 * else there are none, scheduling is off and Studio offers to connect. Keys
 * entered in Studio are tested against the queue and media buckets first: a
 * failed test saves nothing. Saving or removing them rebuilds the profile's
 * Publishing, so scheduling connects or disconnects with no restart.
 *
 * Keys never go into a log line, an error or an answer of this module.
 */
import type { ComposedPublishing } from '../publishing/compose'
import type { PublishingOptions } from '../publishing/routes'
import { r2Client } from '../publishing/scheduling/r2Client'
import { r2ConfigFromEnv, type R2Config, type R2StoreOptions } from '../publishing/scheduling/r2Store'
import type { CredentialsStatus } from '../../shared/credentials'
import type { OpenedStore, R2Keys } from './store'

export type { CredentialsStatus }

const KEY_ID = 'STUDIO_R2_ACCESS_KEY_ID'
const SECRET = 'STUDIO_R2_SECRET_ACCESS_KEY'
/** The settings that say a profile queues on R2; the keys are not among them. */
const R2_SETTINGS = ['STUDIO_R2_ACCOUNT_ID', 'STUDIO_R2_PRIVATE_BUCKET', 'STUDIO_R2_PUBLIC_BUCKET', 'STUDIO_R2_PUBLIC_URL']
/** A key the test lists under: no object is ever named so, so the test reads nothing. */
const CHECK_PREFIX = '_studio_check_'

export interface CredentialsOutcome {
  status: number
  body: CredentialsStatus | { error: string }
}

export interface R2Connection {
  status(): CredentialsStatus
  /** Test keys against both buckets, keep them, connect. A failed test keeps nothing. */
  save(input: Record<string, unknown>): Promise<CredentialsOutcome>
  /** Forget the kept keys and disconnect. */
  remove(): Promise<CredentialsOutcome>
  /** Called with the profile's new Publishing after a save or a removal. */
  onChange(listener: (publishing: PublishingOptions) => void): void
}

export interface ConnectedProfile {
  publishing: PublishingOptions
  describe: string[]
  credentials: R2Connection
}

export interface ConnectOptions {
  profile: string
  /** The profile's settings, keys from the environment included when set. */
  env: NodeJS.ProcessEnv
  store: OpenedStore
  /** Build the profile's Publishing from settings. */
  compose: (env: NodeJS.ProcessEnv) => Promise<ComposedPublishing>
  /** The environment variables of the profile's keys, as messages name them. */
  keyVariables?: [string, string]
  /** How the key test reaches R2 (tests pass a simulated S3 API). */
  r2?: R2StoreOptions
}

/** The profile's settings name R2 buckets, so it needs keys to schedule. */
export const profileQueuesOnR2 = (env: NodeJS.ProcessEnv) => R2_SETTINGS.some((name) => env[name]?.trim())

const KEY_FORMAT = { accessKeyId: /^[0-9a-f]{32}$/i, secretAccessKey: /^[0-9a-f]{64}$/i }

/** The R2 settings of a profile with these keys; throws on settings it cannot use, never naming a key. */
const r2Config = (env: NodeJS.ProcessEnv, keys: R2Keys): R2Config =>
  r2ConfigFromEnv({ ...env, [KEY_ID]: keys.accessKeyId, [SECRET]: keys.secretAccessKey }) as R2Config

/** The settings without R2: no queue source and no scheduler until keys are given. */
function disconnected(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const rest = { ...env }
  for (const name of Object.keys(rest)) if (name.startsWith('STUDIO_R2_') || name === 'STUDIO_QUEUE') delete rest[name]
  return rest
}

/**
 * Publishing without the queue it has on R2: the calendar says the queue
 * cannot be read, as for a queue read error, so planning treats every post
 * as possibly queued and edits none of them.
 */
function withUnreadableQueue(publishing: PublishingOptions, bucket: string): PublishingOptions {
  const load = publishing.loadCalendar
  if (!load) return publishing
  const problem = {
    source: 'queue',
    path: bucket,
    message: 'The queue is on R2 but this computer has no R2 keys: connect the queue in Settings to see what is queued. Until then no post can be moved or changed here.',
  }
  return { ...publishing, loadCalendar: async () => {
    const data = await load()
    return { ...data, problems: [...(data.problems ?? []), problem] }
  } }
}

/** Why R2 refused the keys on one of the buckets, or undefined when both answered. */
async function testKeys(config: R2Config, options: R2StoreOptions): Promise<string | undefined> {
  const client = r2Client(config, options)
  for (const [bucket, label] of [['private', 'queue'], ['public', 'media']] as const) {
    try {
      await client.list(bucket, CHECK_PREFIX)
    } catch (error) {
      // The client's errors are already redacted; only the status is kept.
      const status = /failed: (\d{3})/.exec((error as Error).message)?.[1]
      const why = status ? `R2 refused these keys for the ${label} bucket ${client.name(bucket)} (${status})` : `R2 did not answer for the ${label} bucket ${client.name(bucket)}`
      return `${why}: nothing was saved`
    }
  }
  return undefined
}

export async function connectProfile(options: ConnectOptions): Promise<ConnectedProfile> {
  const { profile, store, compose } = options
  const [idVariable, secretVariable] = options.keyVariables ?? [KEY_ID, SECRET]
  const r2 = profileQueuesOnR2(options.env)
  const fromEnv: R2Keys | undefined =
    options.env[KEY_ID]?.trim() && options.env[SECRET]?.trim()
      ? { accessKeyId: options.env[KEY_ID]!.trim(), secretAccessKey: options.env[SECRET]!.trim() }
      : undefined
  if (!fromEnv && (options.env[KEY_ID]?.trim() || options.env[SECRET]?.trim())) throw new Error(`set ${idVariable} and ${secretVariable} together`)
  const settings = { ...options.env }
  delete settings[KEY_ID]
  delete settings[SECRET]
  const describe: string[] = []
  let storeState: CredentialsStatus['store'] = store.available ? { available: true, name: store.store.name } : { available: false, name: store.name, reason: store.reason }
  let buckets: CredentialsStatus['buckets']
  let source: CredentialsStatus['source'] = 'none'
  let keys: R2Keys | undefined

  if (r2) {
    // The bucket settings are checked now, keys or not, so a bad one stops Studio at startup.
    const config = r2Config(settings, { accessKeyId: 'check', secretAccessKey: 'check' })
    buckets = { queue: config.privateBucket, media: config.publicBucket }
    if (!store.available) describe.push(`No credential store: ${store.reason}. R2 keys come from the environment only`)
    if (fromEnv) {
      keys = fromEnv
      source = 'env'
      describe.push('R2 keys from the environment, for this session')
    } else if (store.available) {
      try {
        keys = await store.store.read(profile)
      } catch {
        storeState = { available: false, name: store.store.name, reason: `${store.store.name} could not be read` }
        describe.push(`No credential store: ${storeState.reason}. R2 keys come from the environment only`)
      }
      if (keys) {
        source = 'store'
        describe.push(`R2 keys from the ${store.store.name}`)
      }
    }
    if (!keys) describe.push('No R2 keys: scheduling is off until you connect the queue in Studio')
  }

  const build = async (current?: R2Keys): Promise<ComposedPublishing> => {
    if (!r2) return compose(options.env)
    if (current) return compose({ ...settings, [KEY_ID]: current.accessKeyId, [SECRET]: current.secretAccessKey })
    const composed = await compose(disconnected(settings))
    return { ...composed, options: withUnreadableQueue(composed.options, buckets?.queue ?? '') }
  }
  const composed = await build(keys)
  const listeners: ((publishing: PublishingOptions) => void)[] = []
  let queue: Promise<unknown> = Promise.resolve()
  /** One save or removal at a time. */
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task)
    queue = next.catch(() => undefined)
    return next
  }

  const status = (): CredentialsStatus => ({
    r2,
    connected: keys !== undefined,
    source,
    store: storeState,
    variables: { accessKeyId: idVariable, secretAccessKey: secretVariable },
    ...(buckets && { buckets }),
  })
  /** A save or removal cannot happen now, or undefined when it can. */
  const refusal = (): CredentialsOutcome | undefined => {
    if (!r2) return { status: 404, body: { error: 'This profile has no R2 buckets' } }
    if (source === 'env') {
      return { status: 409, body: { error: `This session reads the keys from ${idVariable} and ${secretVariable}: unset them to keep keys in the credential store` } }
    }
    if (!store.available || !storeState.available) {
      const reason = storeState.reason ?? (store.available ? '' : store.reason)
      return {
        status: 503,
        body: { error: `No credential store on this system (${reason}): set ${idVariable} and ${secretVariable} in the environment and restart Studio` },
      }
    }
    return undefined
  }
  const connect = async (next: R2Keys | undefined) => {
    const rebuilt = await build(next)
    keys = next
    source = next ? 'store' : 'none'
    for (const listener of listeners) listener(rebuilt.options)
  }

  const credentials: R2Connection = {
    status,
    onChange: (listener) => void listeners.push(listener),

    save: (input) =>
      serial(async () => {
        const refused = refusal()
        if (refused || !store.available) return refused!
        const given = {
          accessKeyId: typeof input.accessKeyId === 'string' ? input.accessKeyId.trim() : '',
          secretAccessKey: typeof input.secretAccessKey === 'string' ? input.secretAccessKey.trim() : '',
        }
        if (!KEY_FORMAT.accessKeyId.test(given.accessKeyId) || !KEY_FORMAT.secretAccessKey.test(given.secretAccessKey)) {
          return { status: 400, body: { error: 'An R2 access key id is 32 hexadecimal characters and its secret 64' } }
        }
        const failed = await testKeys(r2Config(settings, given), options.r2 ?? {})
        if (failed) return { status: 422, body: { error: failed } }
        try {
          await store.store.save(profile, given)
        } catch {
          return { status: 503, body: { error: `Could not save the keys in the ${store.store.name}` } }
        }
        await connect(given)
        return { status: 200, body: status() }
      }),

    remove: () =>
      serial(async () => {
        const refused = refusal()
        if (refused || !store.available) return refused!
        try {
          await store.store.remove(profile)
        } catch {
          return { status: 503, body: { error: `Could not remove the keys from the ${store.store.name}` } }
        }
        await connect(undefined)
        return { status: 200, body: status() }
      }),
  }

  return { publishing: composed.options, describe: [...composed.describe, ...describe], credentials }
}
