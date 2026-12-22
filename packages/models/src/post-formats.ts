/**
 * The formats of one post (ReelForge's post_formats.py): copy.json may say which formats the post
 * needs (`"formats": ["carousel"]`); without the field the post inherits those of the page. A
 * field that is not a list, is empty, names an unknown format or repeats one stops with the
 * reason.
 */

import { pageTypes } from '@social-forge/project'
import { contains, get, isList, sorted, type Py } from './py.ts'

export const FIELD = 'formats'

/** The `formats` field of copy.json is not a usable list: the message says why (a ValueError in
 * ReelForge). */
export class FormatsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FormatsError'
  }
}

/** The formats of the post with copy.json (or its composed post) `copy`: its own, checked, or
 * without the field those of the page (`page`). */
export function of(copy: Py, page: readonly string[]): string[] {
  if (!contains(copy, FIELD)) return [...page]
  const found = get(copy, FIELD)
  const known = pageTypes.FORMATS.join(', ')
  if (!isList(found) || !found.every((item) => typeof item === 'string')) throw new FormatsError(`formats in copy.json is a list of formats among ${known}`)
  const names = found as string[]
  if (!names.length) throw new FormatsError(`formats in copy.json is empty: leave it out to use page.formats, or name at least one of ${known}`)
  const unknown = names.filter((item) => !(pageTypes.FORMATS as readonly string[]).includes(item))
  if (unknown.length) throw new FormatsError(`formats in copy.json has unknown formats: ${unknown.join(', ')} (known: ${known})`)
  const repeated = sorted(new Set(names.filter((item) => names.indexOf(item) !== names.lastIndexOf(item))))
  if (repeated.length) throw new FormatsError(`formats in copy.json repeats ${repeated.join(', ')}: name each of ${known} once`)
  return names
}
