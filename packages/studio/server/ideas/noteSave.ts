/**
 * Saving an idea note through the vault writer, for the routes and for the
 * ideas that follow Publishing: a plain write, or a planned change when the
 * note moves or other notes change with it. A writer refusal becomes an
 * `IdeaRefusal` with its HTTP status, mapped once here (`REFUSAL_STATUS`).
 */
import type { IdeaRefusal } from '../../shared/ideaLake'
import type { IdeaLakePaths } from '../../shared/setup'
import { join } from 'node:path'
import type { VaultChangeRefusal, VaultCreate, VaultNote, VaultOperation, VaultRefusal, VaultWriter } from './vaultWriter'

/** What a save of an idea note works with: the profile's writer, its Idea Lake paths and its today. */
export interface NoteContext {
  writer: VaultWriter
  paths: IdeaLakePaths
  today: () => string
}

/** A refusal with the HTTP status a route answers it with. */
export type Refused = { ok: false; status: number; refusal: IdeaRefusal }

export type Saved = { ok: true; note: VaultNote } | Refused

type WriterCode = VaultRefusal['code'] | VaultChangeRefusal['code'] | Extract<VaultCreate, { ok: false }>['code']

/** The HTTP status of each refusal of the vault writer. */
export const REFUSAL_STATUS: Record<WriterCode, number> = {
  'changed-outside-studio': 409,
  'name-collision': 409,
  exists: 409,
  'not-found': 404,
  'not-writable': 500,
  failed: 500,
}

/** A writer refusal, with its status. */
export function refused(code: Exclude<WriterCode, 'exists'>, error: string): Refused {
  return { ok: false, status: REFUSAL_STATUS[code], refusal: { code, error } }
}

/**
 * Writes `markdown` to the idea note at `path`, still at `version`; with `to`,
 * moves it there (below the ideas folder). With `to` or other operations
 * (`also`, applied before the idea's own: a script note to create or move),
 * through the vault writer's planned change, which rewrites every wikilink to
 * a moved note and changes nothing when any check fails.
 */
export async function saveNote({ writer, paths }: NoteContext, path: string, markdown: string, version: string, to?: string, also: VaultOperation[] = []): Promise<Saved> {
  if (to === undefined && also.length === 0) {
    const written = await writer.write(path, markdown, version)
    return written.ok ? written : refused(written.code, written.error)
  }
  const file = (note: string) => join(paths.ideas!, ...note.split('/'))
  const own: VaultOperation = to === undefined ? { kind: 'write', file: file(path), markdown, version } : { kind: 'move', from: file(path), to: file(to), version, markdown }
  const changed = await writer.change([...also, own], { vault: paths.vault })
  const saved = changed.ok && changed.notes[changed.notes.length - 1]
  if (saved) return { ok: true, note: { path: to ?? path, markdown: saved.markdown, version: saved.version } }
  if (changed.ok) throw new Error('A planned change wrote no note')
  const slash = to?.lastIndexOf('/') ?? -1
  const error =
    changed.code === 'name-collision' && to !== undefined
      ? `A note named "${to.slice(slash + 1).replace(/\.md$/, '')}" is already in ${slash < 0 ? 'the ideas folder' : to.slice(0, slash)}: nothing was changed.`
      : changed.error
  return refused(changed.code, error)
}
