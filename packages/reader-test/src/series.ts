/**
 * The editorial series of one post (ReelForge's series.py, the part the reader test calls):
 * optional metadata of copy.json (`"series": "Toolbox"`). The Engine only checks the field is a
 * nonblank string and keeps it when a text variant is picked. The blind reader never sees it.
 */

import { py } from '@social-forge/project'
import type { Py, PyDict } from '@social-forge/models'

export const FIELD = 'series'

/** The `series` field of copy.json is not a nonblank string: the message says why. */
export class SeriesError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SeriesError'
  }
}

/** The series of the post with copy.json `copy`, or null without the field. */
export function of(copy: PyDict): string | null {
  if (!copy.has(FIELD)) return null
  const found: Py | undefined = copy.get(FIELD)
  if (typeof found !== 'string' || !py.strip(found)) {
    throw new SeriesError(
      "series in copy.json is the name of the post's series, a nonblank string: leave it out for a post outside any series",
    )
  }
  return found
}

/** The series of a post whose draft has `draft` once a text variant with `variant` is picked:
 * the draft's, or the variant's when the draft has none; with the note to print when the two
 * differ. */
export function kept(draft: string | null, variant: string | null): [string | null, string | null] {
  if (draft === null) return [variant, null]
  if (variant !== null && variant !== draft) return [draft, `the series «${draft}» of the draft is kept, not «${variant}» of the variant`]
  return [draft, null]
}
