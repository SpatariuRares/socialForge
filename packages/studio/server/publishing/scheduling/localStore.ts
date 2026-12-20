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
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isMissing, readText } from '../../fs'
import { containerIdsFromText, firstPublishedRound, MANIFEST_VERSION, readOutcomes } from '../sources/queue'
import {
  keyFileName,
  MAX_ROUNDS_READ,
  moveItem,
  newItemKeys,
  QUEUE_KEY,
  QueueConflictError,
  removeItems,
  type ManifestSnapshot,
  type NewQueueItem,
  type QueueFile,
  type QueueItemRecord,
  type QueueStore,
  type Revision,
} from './store'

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

  /** Remove the files of these keys (`QUEUE_KEY` only), then their segment folders. */
  async function removeFiles(all: string[]): Promise<void> {
    const keys = all.filter((key) => QUEUE_KEY.test(key))
    const segments = new Set(keys.map((key) => key.split('/')[0]))
    for (const key of keys) await rm(join(filesDir, key), { force: true })
    for (const segment of segments) await rm(join(filesDir, segment), { recursive: true, force: true })
  }

  /** Copy the files under one new random key segment; removes the copies when one fails. */
  async function upload(files: QueueFile[]): Promise<{ files: string[]; keys: string[] }> {
    const keys = newItemKeys(files)
    try {
      await mkdir(join(filesDir, keys[0].split('/')[0]), { recursive: true })
      for (const [index, file] of files.entries()) await copyFile(file.path, join(filesDir, keys[index]))
    } catch (error) {
      await removeFiles(keys)
      throw error
    }
    return { files: keys.map((key) => pathToFileURL(join(filesDir, key)).href), keys }
  }

  const access = { read, write, removeFiles, upload }

  return {
    readManifest: read,
    removeItems: (ids, expected) => removeItems(access, ids, expected),
    moveItem: (id, at, files, expected) => moveItem(access, id, at, files, expected),

    async sameFiles(keys, files) {
      if (keys.length !== files.length || keys.some((key, index) => !QUEUE_KEY.test(key) || keyFileName(key) !== files[index].name)) return false
      for (const [index, file] of files.entries()) {
        const [stored, local] = await Promise.all([readFile(join(filesDir, keys[index])).catch(() => undefined), readFile(file.path)])
        if (!stored || !stored.equals(local)) return false
      }
      return true
    },

    async addItem(item: NewQueueItem, files, expected) {
      const uploaded = await upload(files)
      try {
        const record: QueueItemRecord = { ...item, ...uploaded }
        const { items } = await read()
        const revision = await write([...items, record], expected)
        return { item: record, revision }
      } catch (error) {
        await removeFiles(uploaded.keys)
        throw error
      }
    },

    async readOutcomes() {
      return readOutcomes(join(dir, 'published.json'))
    },

    async readContainers() {
      const text = await readText(join(dir, 'containers.json'))
      return text === undefined ? new Set<string>() : containerIdsFromText(text)
    },

    async publishedRound(id, since) {
      let names: string[]
      try {
        names = await readdir(join(dir, 'reports'))
      } catch (error) {
        if (isMissing(error)) return undefined
        throw error
      }
      const after = `reports/${new Date(since).toISOString()}`
      const reports = names
        .filter((name) => name.endsWith('.json'))
        .map((name) => `reports/${name}`)
        .filter((name) => name > after)
        .sort()
        .slice(0, MAX_ROUNDS_READ)
      return firstPublishedRound(reports, (name) => readText(join(dir, name)), id)
    },

    async removeItem(id, expected) {
      const { items, revision } = await removeItems(access, [id], expected)
      return { item: items[0], revision }
    },
  }
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
