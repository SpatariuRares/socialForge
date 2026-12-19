/**
 * The queue store on Cloudflare R2, through its S3 API: the files of each
 * item in the public bucket, under `<random>/<file>` (a new random segment
 * per item, never rewritten, cached as immutable), and `manifest.json` and
 * `published.json` in the private bucket.
 *
 * The revision is the manifest's ETag. Every manifest write is conditional:
 * `If-Match: <etag>`, or `If-None-Match: *` when there is no manifest yet. R2
 * evaluates the condition atomically with the write and answers 412 when it
 * fails (https://developers.cloudflare.com/r2/api/s3/conditional-operations/),
 * so two writers, in one process or on two computers, never overwrite each
 * other: the loser gets a `QueueConflictError`.
 *
 * Requests are signed with AWS Signature V4 (aws4fetch). The secret signs
 * them; it is never sent, logged or put in an error.
 */
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { AwsClient } from 'aws4fetch'
import { MANIFEST_VERSION, outcomesFromText } from '../sources/queue'
import {
  QueueConflictError,
  QueueItemNotFoundError,
  type ManifestSnapshot,
  type NewQueueItem,
  type QueueFile,
  type QueueItemRecord,
  type QueueStore,
  type Revision,
} from './store'

export interface R2Config {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  /** Holds the media files, served at `publicUrl`. */
  publicBucket: string
  /** Holds `manifest.json` and `published.json`. */
  privateBucket: string
  /** The public URL of the public bucket (its custom domain), without a trailing slash. */
  publicUrl: string
  /** The jurisdiction of the private bucket (`eu`, ...), when it was created in one. */
  privateJurisdiction?: string
  /** The jurisdiction of the public bucket, when it was created in one. */
  publicJurisdiction?: string
}

export interface R2StoreOptions {
  /** Sends the signed requests. Defaults to the global `fetch`; tests pass a simulated S3 API. */
  fetch?: (request: Request) => Promise<Response>
}

export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'

/** The content types Instagram downloads, by file extension. */
const CONTENT_TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp4': 'video/mp4' }

/** A key this store writes: one random segment, one file name. Anything else is never deleted. */
const KEY = /^[0-9a-f]{32}\/[A-Za-z0-9][A-Za-z0-9._-]*$/

const MANIFEST = 'manifest.json'

export function r2QueueStore(config: R2Config, options: R2StoreOptions = {}): QueueStore {
  const send = options.fetch ?? ((request: Request) => fetch(request))
  const client = new AwsClient({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, service: 's3', region: 'auto' })
  const endpoint = (jurisdiction?: string) => `https://${config.accountId}.${jurisdiction ? `${jurisdiction}.` : ''}r2.cloudflarestorage.com`
  const buckets = {
    public: { name: config.publicBucket, endpoint: endpoint(config.publicJurisdiction) },
    private: { name: config.privateBucket, endpoint: endpoint(config.privateJurisdiction) },
  }
  const publicUrl = config.publicUrl.replace(/\/+$/, '')

  async function request(bucket: keyof typeof buckets, key: string, init: { method: string; headers?: Record<string, string>; body?: Uint8Array }) {
    const { name, endpoint: base } = buckets[bucket]
    const path = key.split('/').map(encodeURIComponent).join('/')
    const signed = await client.sign(`${base}/${encodeURIComponent(name)}/${path}`, init as RequestInit)
    try {
      return await send(signed)
    } catch (error) {
      // Only the cause's message: the request it may carry holds the signed headers.
      throw new Error(`R2 ${init.method} ${name}/${key} failed: ${(error as Error).message}`)
    }
  }

  const failure = async (response: Response, method: string, bucket: string, key: string) => {
    const code = /<Code>([^<]*)<\/Code>/.exec(await response.text().catch(() => ''))?.[1]
    return new Error(`R2 ${method} ${bucket}/${key} failed: ${response.status}${code ? ` ${code}` : ''}`)
  }

  /** The text and ETag of an object of the private bucket, undefined when it does not exist. */
  async function getPrivate(key: string): Promise<{ text: string; etag: string } | undefined> {
    const response = await request('private', key, { method: 'GET' })
    if (response.status === 404) {
      await response.body?.cancel()
      return undefined
    }
    if (!response.ok) throw await failure(response, 'GET', config.privateBucket, key)
    const etag = response.headers.get('etag')
    if (!etag) throw new Error(`R2 GET ${config.privateBucket}/${key} answered without an ETag`)
    return { text: await response.text(), etag }
  }

  async function read(): Promise<ManifestSnapshot> {
    const object = await getPrivate(MANIFEST)
    if (!object) return { items: [], revision: null }
    const where = `${config.privateBucket}/${MANIFEST}`
    let manifest: { version?: unknown; items?: unknown }
    try {
      manifest = JSON.parse(object.text)
    } catch {
      throw new Error(`queue manifest.json is not valid JSON: ${where}`)
    }
    if (typeof manifest !== 'object' || manifest === null || manifest.version !== MANIFEST_VERSION) {
      throw new Error(
        `queue manifest.json: version ${JSON.stringify(manifest?.version ?? null)} is not supported, Studio writes version ${MANIFEST_VERSION}`,
      )
    }
    if (!Array.isArray(manifest.items)) throw new Error(`queue manifest.json: items is not a list: ${where}`)
    return { items: manifest.items, revision: object.etag }
  }

  /** Write the manifest if it is still at `expected`; returns its new ETag. */
  async function write(items: unknown[], expected: Revision): Promise<Revision> {
    const body = new TextEncoder().encode(`${JSON.stringify({ version: MANIFEST_VERSION, items }, null, 2)}\n`)
    const condition: Record<string, string> = expected === null ? { 'If-None-Match': '*' } : { 'If-Match': expected }
    const response = await request('private', MANIFEST, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...condition },
      body,
    })
    if (response.status === 412 || response.status === 409) {
      await response.body?.cancel()
      throw new QueueConflictError()
    }
    if (!response.ok) throw await failure(response, 'PUT', config.privateBucket, MANIFEST)
    await response.body?.cancel()
    return response.headers.get('etag') ?? (await read()).revision
  }

  async function upload(key: string, file: QueueFile, contentType: string): Promise<void> {
    const response = await request('public', key, {
      method: 'PUT',
      headers: { 'Content-Type': contentType, 'Cache-Control': IMMUTABLE_CACHE, 'If-None-Match': '*' },
      body: new Uint8Array(await readFile(file.path)),
    })
    if (!response.ok) throw await failure(response, 'PUT', config.publicBucket, key)
    await response.body?.cancel()
  }

  /** Delete the keys this store writes; a failure leaves the others to try. */
  async function removeFiles(keys: string[]): Promise<void> {
    const errors: Error[] = []
    for (const key of keys.filter((entry) => KEY.test(entry))) {
      const response = await request('public', key, { method: 'DELETE' }).catch((error: Error) => error)
      if (response instanceof Error) errors.push(response)
      else if (!response.ok && response.status !== 404) errors.push(await failure(response, 'DELETE', config.publicBucket, key))
      else await response.body?.cancel()
    }
    if (errors.length > 0) console.warn(`Could not remove ${errors.length} queue file(s): ${errors.map((error) => error.message).join('; ')}`)
  }

  return {
    readManifest: read,

    async readPublished() {
      const object = await getPrivate('published.json')
      return new Set(object ? outcomesFromText(object.text, `${config.privateBucket}/published.json`).keys() : [])
    },

    async addItem(item: NewQueueItem, files, expected) {
      const segment = randomBytes(16).toString('hex')
      const keys = files.map((file) => `${segment}/${file.name}`)
      if (keys.some((key) => !KEY.test(key))) throw new Error('A queue file name must be one plain file name')
      const types = files.map((file) => {
        const type = CONTENT_TYPES[extname(file.name).toLowerCase()]
        if (!type) throw new Error(`${file.name}: only .jpg, .jpeg and .mp4 files can be queued`)
        return type
      })
      // Fail fast on stale data, before uploading; the conditional write below is the real guard.
      const { items, revision } = await read()
      if (revision !== expected) throw new QueueConflictError()
      const uploaded: string[] = []
      try {
        for (const [index, file] of files.entries()) {
          uploaded.push(keys[index])
          await upload(keys[index], file, types[index])
        }
        const record: QueueItemRecord = { ...item, files: keys.map((key) => `${publicUrl}/${key}`), keys }
        const next = await write([...items, record], expected)
        return { item: record, revision: next }
      } catch (error) {
        await removeFiles(uploaded)
        throw error
      }
    },

    async removeItem(id, expected) {
      const { items, revision } = await read()
      if (revision !== expected) throw new QueueConflictError()
      const index = items.findIndex((entry) => (entry as { id?: unknown } | null)?.id === id)
      if (index === -1) throw new QueueItemNotFoundError(id)
      const record = items[index] as QueueItemRecord
      const next = await write(
        items.filter((_, other) => other !== index),
        expected,
      )
      await removeFiles(Array.isArray(record.keys) ? record.keys.filter((key) => typeof key === 'string') : [])
      return { item: record, revision: next }
    },
  }
}

const REQUIRED = {
  accountId: 'STUDIO_R2_ACCOUNT_ID',
  accessKeyId: 'STUDIO_R2_ACCESS_KEY_ID',
  secretAccessKey: 'STUDIO_R2_SECRET_ACCESS_KEY',
  publicBucket: 'STUDIO_R2_PUBLIC_BUCKET',
  privateBucket: 'STUDIO_R2_PRIVATE_BUCKET',
  publicUrl: 'STUDIO_R2_PUBLIC_URL',
} as const

/**
 * The R2 queue store, from `STUDIO_R2_*` environment variables (README,
 * "Schedule on R2"). Undefined when none of the required ones is set; throws,
 * naming the variables and never their values, when only some are.
 */
export function r2ConfigFromEnv(env: NodeJS.ProcessEnv): R2Config | undefined {
  const values = Object.fromEntries(Object.entries(REQUIRED).map(([field, variable]) => [field, env[variable]?.trim() ?? ''])) as Record<
    keyof typeof REQUIRED,
    string
  >
  const missing = Object.entries(REQUIRED)
    .filter(([field]) => values[field as keyof typeof REQUIRED] === '')
    .map(([, variable]) => variable)
  if (missing.length === Object.keys(REQUIRED).length) return undefined
  if (missing.length > 0) throw new Error(`R2 queue store: set ${missing.join(', ')} too`)
  if (!/^https:\/\/[^/\s]+/.test(values.publicUrl)) throw new Error('STUDIO_R2_PUBLIC_URL must be an https:// URL, the public bucket\'s domain')
  const config: R2Config = { ...values, publicUrl: values.publicUrl.replace(/\/+$/, '') }
  const privateJurisdiction = env.STUDIO_R2_PRIVATE_JURISDICTION?.trim()
  const publicJurisdiction = env.STUDIO_R2_PUBLIC_JURISDICTION?.trim()
  if (privateJurisdiction) config.privateJurisdiction = privateJurisdiction
  if (publicJurisdiction) config.publicJurisdiction = publicJurisdiction
  return config
}
