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
 * Requests go through the shared R2 client (`r2Client.ts`), which signs them
 * and keeps the credentials out of every error.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { publicUrlProblem } from '../../../shared/setup'
import { r2Client } from './r2Client'
import { containerIdsFromText, firstPublishedRound, MANIFEST_VERSION, outcomesFromText } from '../sources/queue'
import {
  keyFileName,
  MAX_ROUNDS_READ,
  addItems,
  moveItem,
  newItemKeys,
  QUEUE_KEY,
  QueueConflictError,
  removeItems,
  type ManifestSnapshot,
  type NewQueueItem,
  type Outcome,
  type QueueFile,
  type QueueItemRecord,
  type QueueStore,
  type Revision,
} from './store'

/** The metadata header with the MD5 of an uploaded file's bytes. */
const STORED_MD5 = 'x-amz-meta-md5'
/** The ETag of an object uploaded in parts: a hash and the number of parts, not an MD5. */
const MULTIPART_ETAG = /-\d+$/
const md5Of = (bytes: Buffer) => createHash('md5').update(bytes).digest('hex')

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

const MANIFEST = 'manifest.json'

export function r2QueueStore(config: R2Config, options: R2StoreOptions = {}): QueueStore {
  const r2 = r2Client(config, options)
  const { request, failure } = r2
  const publicUrl = config.publicUrl.replace(/\/+$/, '')

  /** The text and ETag of an object of the private bucket, undefined when it does not exist. */
  const getPrivate = (key: string) => r2.get('private', key)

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
    if (!response.ok) throw await failure(response, 'PUT', 'private', MANIFEST)
    await response.body?.cancel()
    return response.headers.get('etag') ?? (await read()).revision
  }

  async function upload(key: string, file: QueueFile, contentType: string): Promise<void> {
    const bytes = await readFile(file.path)
    const response = await request('public', key, {
      method: 'PUT',
      // The MD5 kept with the object says it is unchanged even when its ETag is not one (`storedAs`).
      headers: { 'Content-Type': contentType, 'Cache-Control': IMMUTABLE_CACHE, 'If-None-Match': '*', [STORED_MD5]: md5Of(bytes) },
      body: new Uint8Array(bytes),
    })
    if (!response.ok) throw await failure(response, 'PUT', 'public', key)
    await response.body?.cancel()
  }

  /** Delete the keys this store writes; a failure leaves the others to try. */
  async function removeFiles(keys: string[]): Promise<void> {
    const errors: Error[] = []
    for (const key of keys.filter((entry) => QUEUE_KEY.test(entry))) {
      const response = await request('public', key, { method: 'DELETE' }).catch((error: Error) => error)
      if (response instanceof Error) errors.push(response)
      else if (!response.ok && response.status !== 404) errors.push(await failure(response, 'DELETE', 'public', key))
      else await response.body?.cancel()
    }
    if (errors.length > 0) console.warn(`Could not remove ${errors.length} queue file(s): ${errors.map((error) => error.message).join('; ')}`)
  }

  /** The content type of each file; throws on one Instagram does not download. */
  function contentTypes(files: QueueFile[]): string[] {
    return files.map((file) => {
      const type = CONTENT_TYPES[extname(file.name).toLowerCase()]
      if (!type) throw new Error(`${file.name}: only .jpg, .jpeg and .mp4 files can be queued`)
      return type
    })
  }

  /** Upload the files under one new random key segment; removes what it uploaded when one fails. */
  async function uploadAll(files: QueueFile[], keys = newItemKeys(files), types = contentTypes(files)): Promise<{ files: string[]; keys: string[] }> {
    const uploaded: string[] = []
    try {
      for (const [index, file] of files.entries()) {
        uploaded.push(keys[index])
        await upload(keys[index], file, types[index])
      }
    } catch (error) {
      await removeFiles(uploaded)
      throw error
    }
    return { files: keys.map((key) => `${publicUrl}/${key}`), keys }
  }

  /**
   * Whether a stored file holds these bytes. A single PUT (how this store
   * uploads) gives an object whose ETag is the MD5 of its bytes. An object
   * uploaded in parts has an ETag `<hash>-<parts>`, no MD5: it counts as
   * changed, unless its size and the MD5 this store kept with it match.
   */
  async function storedAs(key: string, path: string): Promise<boolean> {
    const response = await request('public', key, { method: 'HEAD' })
    await response.body?.cancel()
    if (response.status === 404) return false
    if (!response.ok) throw await failure(response, 'HEAD', 'public', key)
    const bytes = await readFile(path)
    const md5 = md5Of(bytes)
    const etag = response.headers.get('etag')?.replace(/"/g, '') ?? ''
    if (!MULTIPART_ETAG.test(etag)) return etag === md5
    return response.headers.get(STORED_MD5) === md5 && response.headers.get('content-length') === String(bytes.length)
  }

  const access = { read, write, removeFiles, upload: (files: QueueFile[]) => uploadAll(files) }

  async function readOutcomes() {
    const object = await getPrivate('published.json')
    return object ? outcomesFromText(object.text, `${config.privateBucket}/published.json`) : new Map<string, Outcome>()
  }

  const mediaProblem = publicUrlProblem(publicUrl)
  return {
    ...(mediaProblem && { mediaProblem }),
    readManifest: read,
    removeItems: (ids, expected) => removeItems(access, ids, expected),
    moveItem: (id, at, files, expected) => moveItem(access, id, at, files, expected),
    addItems: (entries, expected) => addItems(access, entries, expected),

    async sameFiles(keys, files) {
      if (keys.length !== files.length || keys.some((key, index) => !QUEUE_KEY.test(key) || keyFileName(key) !== files[index].name)) return false
      for (const [index, file] of files.entries()) if (!(await storedAs(keys[index], file.path))) return false
      return true
    },

    readOutcomes,

    async readContainers() {
      const object = await getPrivate('containers.json')
      return object ? containerIdsFromText(object.text) : new Set<string>()
    },

    async publishedRound(id, since) {
      const after = `reports/${new Date(since).toISOString()}`
      const names = (await r2.list('private', 'reports/', after)).filter((name) => name.endsWith('.json')).slice(0, MAX_ROUNDS_READ)
      return firstPublishedRound(names, async (name) => (await getPrivate(name))?.text, id)
    },

    async addItem(item: NewQueueItem, files, expected) {
      const keys = newItemKeys(files)
      const types = contentTypes(files)
      // Fail fast on stale data, before uploading; the conditional write below is the real guard.
      const { items, revision } = await read()
      if (revision !== expected) throw new QueueConflictError()
      const uploaded = await uploadAll(files, keys, types)
      try {
        const record: QueueItemRecord = { ...item, ...uploaded }
        const next = await write([...items, record], expected)
        return { item: record, revision: next }
      } catch (error) {
        await removeFiles(uploaded.keys)
        throw error
      }
    },

    async removeItem(id, expected) {
      const { items, revision } = await removeItems(access, [id], expected)
      return { item: items[0], revision }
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
