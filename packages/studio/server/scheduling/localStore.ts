/**
 * The queue store in a local folder: `manifest.json` and `published.json`
 * at its top, each item's files under `files/<random>/<file>`, their URLs
 * `file://` URLs. For tests and local use: nothing goes on line.
 *
 * The conditional write is emulated: the revision is a hash of the manifest
 * bytes, compared right before the write, which replaces the file at once
 * (write then rename). It protects one machine's writers from stale data,
 * not two processes writing in the same instant.
 */
import { createHash, randomBytes } from 'node:crypto'
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readText } from '../fs'
import { MANIFEST_VERSION, readOutcomes } from '../sources/queue'
import {
  QueueConflictError,
  QueueItemNotFoundError,
  type ManifestSnapshot,
  type NewQueueItem,
  type QueueItemRecord,
  type QueueStore,
  type Revision,
} from './store'

/** A key this store writes: one random segment, one file name. Anything else is never deleted. */
const KEY = /^[0-9a-f]{32}\/[A-Za-z0-9][A-Za-z0-9._-]*$/

export function localQueueStore(dir: string): QueueStore {
  const manifestPath = join(dir, 'manifest.json')
  const filesDir = join(dir, 'files')

  async function read(): Promise<ManifestSnapshot> {
    const text = await readText(manifestPath)
    if (text === undefined) return { items: [], revision: null }
    let manifest: { version?: unknown; items?: unknown }
    try {
      manifest = JSON.parse(text)
    } catch {
      throw new Error(`queue manifest.json is not valid JSON: ${manifestPath}`)
    }
    if (typeof manifest !== 'object' || manifest === null || manifest.version !== MANIFEST_VERSION) {
      throw new Error(
        `queue manifest.json: version ${JSON.stringify(manifest?.version ?? null)} is not supported, Studio writes version ${MANIFEST_VERSION}`,
      )
    }
    if (!Array.isArray(manifest.items)) throw new Error(`queue manifest.json: items is not a list: ${manifestPath}`)
    return { items: manifest.items, revision: hash(text) }
  }

  async function write(items: unknown[], expected: Revision): Promise<Revision> {
    if ((await read()).revision !== expected) throw new QueueConflictError()
    const text = `${JSON.stringify({ version: MANIFEST_VERSION, items }, null, 2)}\n`
    const temporary = join(dir, `.manifest.${randomBytes(6).toString('hex')}.tmp`)
    await writeFile(temporary, text)
    await rename(temporary, manifestPath)
    return hash(text)
  }

  async function removeFiles(keys: string[]): Promise<void> {
    const segments = new Set(keys.filter((key) => KEY.test(key)).map((key) => key.split('/')[0]))
    for (const key of keys) if (KEY.test(key)) await rm(join(filesDir, key), { force: true })
    for (const segment of segments) await rm(join(filesDir, segment), { recursive: true, force: true })
  }

  return {
    readManifest: read,

    async readPublished() {
      return new Set((await readOutcomes(join(dir, 'published.json'))).keys())
    },

    async addItem(item: NewQueueItem, files, expected) {
      const segment = randomBytes(16).toString('hex')
      const keys = files.map((file) => `${segment}/${file.name}`)
      if (keys.some((key) => !KEY.test(key))) throw new Error('A queue file name must be one plain file name')
      try {
        await mkdir(join(filesDir, segment), { recursive: true })
        for (const [index, file] of files.entries()) await copyFile(file.path, join(filesDir, keys[index]))
        const record: QueueItemRecord = {
          ...item,
          files: keys.map((key) => pathToFileURL(join(filesDir, key)).href),
          keys,
        }
        const { items } = await read()
        const revision = await write([...items, record], expected)
        return { item: record, revision }
      } catch (error) {
        await removeFiles(keys)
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

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
