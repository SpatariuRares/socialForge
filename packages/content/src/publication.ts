/**
 * The publication record of a post, publication.json in its folder, as the Handoff reads it
 * (ReelForge's publication.py `read` and `describe`). Writing it (`reelforge record`) is not here:
 * Studio is its one writer (README, "The publication record").
 */

import { py, pyjson, pypath } from '@social-forge/project'

export const FILE = 'publication.json'

/** The publication.json of the post in `folder`, null without. */
export function read(folder: string): py.Py | null {
  const file = pypath.join(folder, FILE)
  return pypath.isFile(file) ? pyjson.loads(pypath.readText(file)) : null
}

/** One line on a publication: where, when and by whom. */
export function describe(data: py.PyDict): string {
  const shown = (key: string): string => py.str(data.has(key) ? data.get(key) : null)
  return `${shown('url')} on ${shown('date')} by ${shown('account')}`
}
