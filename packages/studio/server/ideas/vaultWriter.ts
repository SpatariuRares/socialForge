/**
 * The vault writer: the one place Studio touches the files of a profile's
 * ideas source (ADR 0001). Every read gives the note's version, a hash of its
 * bytes; every write sends it back and is refused when the note changed since
 * (edited in Obsidian, say), so neither editor loses the other's changes.
 *
 * Only notes inside the ideas folder are read or written: a path that leaves
 * it (`..`, an absolute path, a hidden entry, a link out of the folder) names
 * no note. Writes are one at a time, each by a temporary file renamed over
 * the note, so a note is never left half written. A new note is created only
 * where no file is: it is never written over one.
 */
import { createHash, randomBytes } from 'node:crypto'
import { link, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import { isMissing } from '../fs'

/** A note as the vault holds it, with the version a write must send back. */
export interface VaultNote {
  /** Its path below the ideas folder, `/`-separated, with `.md`. */
  path: string
  markdown: string
  version: string
}

/** Why a write did not happen. */
export type VaultRefusal =
  /** The note changed since the version the write sends was read. */
  | { code: 'changed-outside-studio'; error: string }
  /** No note at that path inside the ideas folder. */
  | { code: 'not-found'; error: string }

export type VaultWrite = { ok: true; note: VaultNote } | ({ ok: false } & VaultRefusal)

/** A create: the new note, or why there is none (a file already at that path is left as it is). */
export type VaultCreate = { ok: true; note: VaultNote } | { ok: false; code: 'exists' | 'not-found'; error: string }

export interface VaultWriter {
  /** The note at `path`, or undefined when there is none inside the ideas folder. */
  read(path: string): Promise<VaultNote | undefined>
  /** Writes `markdown` over the note at `path` only if it is still at `version`. */
  write(path: string, markdown: string, version: string): Promise<VaultWrite>
  /** Creates the note at `path` in a folder the ideas folder already holds; refused when a file is there. */
  create(path: string, markdown: string): Promise<VaultCreate>
}

export const CHANGED_OUTSIDE_STUDIO = 'The note changed outside Studio since it was read: reload it before saving.'

export const versionOf = (markdown: string | Buffer): string => createHash('sha256').update(markdown).digest('hex')

/** The vault writer of the ideas folder `folder`. */
export function createVaultWriter(folder: string): VaultWriter {
  let queue: Promise<unknown> = Promise.resolve()
  /** Runs writes one after the other, so two saves never interleave their check and their write. */
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task)
    queue = run.catch(() => undefined)
    return run
  }

  const read = async (path: string): Promise<VaultNote | undefined> => {
    const file = await fileOf(folder, path)
    if (!file) return undefined
    const markdown = await readExisting(file)
    return markdown === undefined ? undefined : { path, markdown, version: versionOf(markdown) }
  }

  return {
    read,
    write: (path, markdown, version) =>
      serial(async (): Promise<VaultWrite> => {
        const file = await fileOf(folder, path)
        const current = file && (await readExisting(file))
        if (!file || current === undefined) return { ok: false, code: 'not-found', error: `No note at ${path}` }
        if (versionOf(current) !== version) return { ok: false, code: 'changed-outside-studio', error: CHANGED_OUTSIDE_STUDIO }
        const temporary = join(dirname(file), `.${basename(file)}.studio-${randomBytes(6).toString('hex')}.tmp`)
        try {
          await writeFile(temporary, markdown, { flag: 'wx' })
          await rename(temporary, file)
        } catch (error) {
          await rm(temporary, { force: true })
          throw error
        }
        return { ok: true, note: { path, markdown, version: versionOf(markdown) } }
      }),
    create: (path, markdown) =>
      serial(async (): Promise<VaultCreate> => {
        const file = await newFileOf(folder, path)
        if (!file) return { ok: false, code: 'not-found', error: `No folder for ${path} in the ideas folder` }
        // Written whole to a temporary file, then linked in place: a link never replaces an existing file.
        const temporary = join(dirname(file), `.${basename(file)}.studio-${randomBytes(6).toString('hex')}.tmp`)
        try {
          await writeFile(temporary, markdown, { flag: 'wx' })
          await link(temporary, file)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EEXIST') return { ok: false, code: 'exists', error: `A file is already at ${path}` }
          throw error
        } finally {
          await rm(temporary, { force: true })
        }
        return { ok: true, note: { path, markdown, version: versionOf(markdown) } }
      }),
  }
}

/** A note path Studio accepts: relative, `/`-separated, `.md`, no hidden, empty, `.` or `..` segment. */
export function isNotePath(path: string): boolean {
  if (!path.endsWith('.md') || /[\\\0]/.test(path)) return false
  return path.split('/').every((segment) => segment !== '' && !segment.startsWith('.'))
}

/** The real file of `path` inside the ideas folder; undefined when the path, or a link on it, leads out. */
async function fileOf(folder: string, path: string): Promise<string | undefined> {
  if (!isNotePath(path)) return undefined
  try {
    const root = await realpath(folder)
    const file = await realpath(join(root, ...path.split('/')))
    return file.startsWith(root + sep) ? file : undefined
  } catch (error) {
    if (isMissing(error) || (error as NodeJS.ErrnoException).code === 'ENOTDIR') return undefined
    throw error
  }
}

/** The file a new note at `path` would be: its folder must exist inside the ideas folder, links resolved. */
async function newFileOf(folder: string, path: string): Promise<string | undefined> {
  if (!isNotePath(path)) return undefined
  const segments = path.split('/')
  try {
    const root = await realpath(folder)
    const parent = await realpath(join(root, ...segments.slice(0, -1)))
    if (parent !== root && !parent.startsWith(root + sep)) return undefined
    return join(parent, segments[segments.length - 1])
  } catch (error) {
    if (isMissing(error) || (error as NodeJS.ErrnoException).code === 'ENOTDIR') return undefined
    throw error
  }
}

async function readExisting(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}
