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
 *
 * A planned change (`change`) renames or moves notes and rewrites the
 * wikilinks to them (`wikilinks.ts`) in every note of the link root: the
 * vault root when it holds the ideas folder, else the ideas folder. It is
 * checked whole before anything is applied, and undone if applying fails.
 */
import { createHash, randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { access, link, lstat, readFile, readdir, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import { isMissing } from '../fs'
import { rewriteLinks, type LinkMove } from './wikilinks'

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
  /**
   * A planned change: the operations, checked whole before any is applied,
   * plus the wikilink rewrites the moves cause in every other note of the
   * link root (the vault root, or the ideas folder without one). A refused
   * check leaves every file untouched; a failure while applying undoes what
   * was applied. `options.vault` gives the vault root for this change, in
   * place of the writer's own (a writer shared by several routes may be made
   * without one).
   */
  change(operations: VaultOperation[], options?: VaultWriterOptions): Promise<VaultChange>
}

/**
 * One operation of a planned change, on files given by absolute path inside
 * the link root. Moving an idea to Script creates its script note (`create`);
 * later stages move script notes (`move`).
 */
export type VaultOperation =
  /** Creates the note `file`, in a folder the link root already holds, where no file may be. */
  | { kind: 'create'; file: string; markdown: string }
  /** Writes `markdown` over the note at `file`, if it is still at `version`. */
  | { kind: 'write'; file: string; markdown: string; version: string }
  /**
   * Moves (renames) the note at `from`, still at `version`, to `to`, where no
   * file may be, with `markdown` as its new content (its own when absent);
   * every wikilink to it in the link root is rewritten.
   */
  | { kind: 'move'; from: string; to: string; version: string; markdown?: string }

/** Why a planned change did not happen: nothing was changed on disk. */
export type VaultChangeRefusal =
  | { code: 'changed-outside-studio' | 'not-found' | 'name-collision' | 'not-writable' | 'failed'; error: string }

export type VaultChange =
  | {
      ok: true
      /** The notes the operations wrote, in operation order, with their files and new versions. */
      notes: { file: string; markdown: string; version: string }[]
      /** The other notes whose links were rewritten, by path below the link root. */
      relinked: string[]
    }
  | ({ ok: false } & VaultChangeRefusal)

export interface VaultWriterOptions {
  /** The vault root: the links to a moved note are rewritten in every note under it. Without one, only under the ideas folder. */
  vault?: string
}

export const CHANGED_OUTSIDE_STUDIO = 'The note changed outside Studio since it was read: reload it before saving.'

export const versionOf = (markdown: string | Buffer): string => createHash('sha256').update(markdown).digest('hex')

/** The vault writer of the ideas folder `folder`. */
export function createVaultWriter(folder: string, options: VaultWriterOptions = {}): VaultWriter {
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
    change: (operations, given) => serial(() => applyChange(folder, given?.vault ?? options.vault, operations)),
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

/** The folder links are rewritten in: the vault root when it holds the ideas folder, else the ideas folder. */
export async function linkRoot(folder: string, vault: string | undefined): Promise<{ root: string; tails: boolean }> {
  const ideas = await realpath(folder)
  if (vault) {
    const root = await realpath(vault).catch(() => undefined)
    if (root && (ideas === root || ideas.startsWith(root + sep))) return { root, tails: false }
  }
  return { root: ideas, tails: true }
}

/** `file`'s path below `root`, `/`-separated, when it is a note path there (its folder's links resolved); else undefined. */
async function belowRoot(root: string, file: string): Promise<string | undefined> {
  try {
    const parent = await realpath(dirname(file))
    if (parent !== root && !parent.startsWith(root + sep)) return undefined
    const path = relative(root, join(parent, basename(file))).split(sep).join('/')
    return isNotePath(path) ? path : undefined
  } catch (error) {
    if (isMissing(error) || (error as NodeJS.ErrnoException).code === 'ENOTDIR') return undefined
    throw error
  }
}

/** Every note below `root`, `/`-separated: hidden entries (`.obsidian`, `.trash`) and symbolic links are left out. */
async function notesBelow(root: string): Promise<string[]> {
  const notes: string[] = []
  const walk = async (folder: string, prefix: string) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      if (entry.isDirectory()) await walk(join(folder, entry.name), `${prefix}${entry.name}/`)
      else if (entry.isFile() && entry.name.endsWith('.md')) notes.push(prefix + entry.name)
    }
  }
  await walk(root, '')
  return notes
}

async function writable(...paths: string[]): Promise<boolean> {
  try {
    for (const path of paths) await access(path, constants.W_OK)
    return true
  } catch {
    return false
  }
}

const temporaryFor = (file: string) => join(dirname(file), `.${basename(file)}.studio-${randomBytes(6).toString('hex')}.tmp`)

/** Writes `markdown` over `file` through a temporary file renamed in place. */
async function replaceFile(file: string, markdown: string): Promise<void> {
  const temporary = temporaryFor(file)
  try {
    await writeFile(temporary, markdown, { flag: 'wx' })
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}

/** Creates `file` with `markdown`, never over an existing file: a link of a temporary file fails when one is there. */
async function createFile(file: string, markdown: string): Promise<void> {
  const temporary = temporaryFor(file)
  try {
    await writeFile(temporary, markdown, { flag: 'wx' })
    await link(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}

class Refused extends Error {
  constructor(readonly refusal: VaultChangeRefusal) {
    super(refusal.error)
  }
}

const NOTHING_CHANGED = 'nothing was changed.'

/** A note a change writes: where, what it holds now, what it will hold. */
interface Planned {
  file: string
  path: string
  original: string
  markdown: string
}

/**
 * Checks every operation and the link rewrites they cause, then applies them
 * in an order that can be undone: new notes and moved notes are first created
 * at their paths (never over a file), then every write and link rewrite replaces its
 * note, and the old paths of the moved notes are removed last. Each note is
 * checked again just before it is replaced or removed. When any step fails,
 * the steps done are undone in reverse order (created notes removed, replaced
 * notes written back, removed notes created again), so the vault is as it was.
 */
async function applyChange(folder: string, vault: string | undefined, operations: VaultOperation[]): Promise<VaultChange> {
  const { root, tails } = await linkRoot(folder, vault)
  const refuse = (code: VaultChangeRefusal['code'], error: string): VaultChange => ({ ok: false, code, error })

  // 1. Check every operation.
  const writes: Planned[] = []
  const moves: (Planned & { to: string; toPath: string })[] = []
  const creates: { file: string; path: string; markdown: string }[] = []
  const written: ({ file: string; markdown: string } | { to: string; markdown: string })[] = []
  const targets = new Set<string>()
  const taken = async (path: string, file: string) =>
    targets.has(path.toLowerCase()) || (await lstat(file).then(() => true, (error) => (isMissing(error) ? false : Promise.reject(error))))
  for (const operation of operations) {
    if (operation.kind === 'create') {
      const path = await belowRoot(root, operation.file)
      if (path === undefined) return refuse('not-found', `No folder for ${operation.file} in the vault`)
      const file = join(root, ...path.split('/'))
      if (await taken(path, file)) return refuse('name-collision', `A file is already at ${path}: ${NOTHING_CHANGED}`)
      targets.add(path.toLowerCase())
      if (!(await writable(dirname(file)))) return refuse('not-writable', `Studio cannot write ${path}: ${NOTHING_CHANGED}`)
      creates.push({ file, path, markdown: operation.markdown })
      written.push(creates[creates.length - 1])
      continue
    }
    const file = operation.kind === 'write' ? operation.file : operation.from
    const path = await belowRoot(root, file)
    const original = path === undefined ? undefined : await readExisting(join(root, ...path.split('/')))
    if (path === undefined || original === undefined) return refuse('not-found', `No note at ${path ?? file}`)
    if (versionOf(original) !== operation.version) return refuse('changed-outside-studio', CHANGED_OUTSIDE_STUDIO)
    const real = join(root, ...path.split('/'))
    if (operation.kind === 'write') {
      if (!(await writable(real, dirname(real)))) return refuse('not-writable', `Studio cannot write ${path}: ${NOTHING_CHANGED}`)
      writes.push({ file: real, path, original, markdown: operation.markdown })
      written.push(writes[writes.length - 1])
      continue
    }
    const toPath = await belowRoot(root, operation.to)
    if (toPath === undefined) return refuse('not-found', `No folder for ${operation.to} in the vault`)
    const to = join(root, ...toPath.split('/'))
    if (await taken(toPath, to)) return refuse('name-collision', `A file is already at ${toPath}: ${NOTHING_CHANGED}`)
    targets.add(toPath.toLowerCase())
    if (!(await writable(dirname(real), dirname(to)))) return refuse('not-writable', `Studio cannot write ${toPath}: ${NOTHING_CHANGED}`)
    moves.push({ file: real, path, original, markdown: operation.markdown ?? original, to, toPath })
    written.push(moves[moves.length - 1])
  }

  // 2. The link rewrites, in the notes of the operations and in every other note below the root.
  const linkMoves: LinkMove[] = moves.map(({ path, toPath }) => ({ from: path, to: toPath }))
  const before = await notesBelow(root)
  const gone = new Set(linkMoves.map((move) => move.from))
  const context = { before, after: [...before.filter((path) => !gone.has(path)), ...linkMoves.map((move) => move.to), ...creates.map((create) => create.path)], tails }
  for (const planned of [...creates, ...writes, ...moves]) planned.markdown = rewriteLinks(planned.markdown, linkMoves, context)
  const own = new Set([...writes, ...moves].map((planned) => planned.path))
  const relinks: Planned[] = []
  for (const path of before) {
    if (own.has(path) || linkMoves.length === 0) continue
    const file = join(root, ...path.split('/'))
    const original = await readExisting(file)
    if (original === undefined) continue
    const markdown = rewriteLinks(original, linkMoves, context)
    if (markdown === original) continue
    if (!(await writable(file, dirname(file)))) return refuse('not-writable', `Studio cannot write ${path}: ${NOTHING_CHANGED}`)
    relinks.push({ file, path, original, markdown })
  }

  // 3. Apply, keeping how to undo each step.
  const undo: (() => Promise<void>)[] = []
  const unchanged = async ({ file, original }: Planned) => {
    const now = await readExisting(file)
    if (now !== original) throw new Refused({ code: 'changed-outside-studio', error: CHANGED_OUTSIDE_STUDIO })
  }
  try {
    for (const { file, path, markdown } of [...creates, ...moves.map((move) => ({ file: move.to, path: move.toPath, markdown: move.markdown }))]) {
      try {
        await createFile(file, markdown)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Refused({ code: 'name-collision', error: `A file is already at ${path}: ${NOTHING_CHANGED}` })
        throw error
      }
      undo.push(() => rm(file, { force: true }))
    }
    for (const planned of [...writes, ...relinks]) {
      await unchanged(planned)
      await replaceFile(planned.file, planned.markdown)
      undo.push(() => replaceFile(planned.file, planned.original))
    }
    for (const move of moves) {
      await unchanged(move)
      await unlink(move.file)
      undo.push(() => createFile(move.file, move.original))
    }
  } catch (error) {
    const failures: string[] = []
    for (const step of undo.reverse()) await step().catch((undoError: Error) => failures.push(undoError.message))
    if (failures.length > 0) return refuse('failed', `The change failed (${(error as Error).message}) and could not be undone whole: ${failures.join('; ')}`)
    if (error instanceof Refused) return { ok: false, ...error.refusal }
    return refuse('failed', `The change failed (${(error as Error).message}): ${NOTHING_CHANGED}`)
  }

  return {
    ok: true,
    notes: written.map((planned) => ({ file: 'to' in planned ? planned.to : planned.file, markdown: planned.markdown, version: versionOf(planned.markdown) })),
    relinked: relinks.map((planned) => planned.path),
  }
}
