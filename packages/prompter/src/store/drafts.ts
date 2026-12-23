/** The drafts of a content folder, for the author to choose what is being recorded. */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Draft } from '../types.ts'
import { StoreError } from './errors.ts'

const DRAFTS = 'drafts'
const STATES = [DRAFTS, 'approved', 'published']

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

/** `title` or `name` of the copy.json; undefined when it has neither or cannot be read. */
function titleOf(copy: string): string | undefined {
  try {
    const read = JSON.parse(readFileSync(copy, 'utf8'))
    return text(read?.title) ?? text(read?.name)
  } catch {
    return undefined
  }
}

/** The posts in <content>/drafts, or in <content> when it has no state folders; the last one worked on first. */
export function listDrafts(content: string): Draft[] {
  const root = resolve(content)
  if (!existsSync(root)) throw new StoreError(`no content folder at ${root}`)
  const parent = STATES.some((state) => existsSync(join(root, state))) ? join(root, DRAFTS) : root
  if (!existsSync(parent)) return []
  return readdirSync(parent)
    .map((id) => ({ id, folder: join(parent, id), written: statSync(join(parent, id, 'copy.json'), { throwIfNoEntry: false })?.mtimeMs }))
    .filter((post) => post.written !== undefined)
    .sort((a, b) => b.written! - a.written! || b.id.localeCompare(a.id))
    .map(({ id, folder }) => ({ id, title: titleOf(join(folder, 'copy.json')) ?? id, folder }))
}
