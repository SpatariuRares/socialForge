/**
 * What the configuration and the states need of the facts of a post (ReelForge's facts.py): the
 * core fields, the types of the extra fields a brand pack declares, and the safe post identifier.
 */

/** The types of the extra fields a brand pack can declare, and what they mean. */
export const FIELD_TYPES = {
  string: 'a string or null',
  strings: 'a list of strings',
  boolean: 'true or false',
  points: 'a list of points [x, y]',
  mapping: 'a table of strings (or null)',
} as const

/** The core fields: a brand pack does not declare them again. */
export const CORE = ['name', 'research', 'inspiration', 'site', 'photos', 'instagram', 'instagram_site'] as const

/** A safe identifier as a folder name and as an argument: letters, digits, «.», «_» and «-», with
 * no «/», not starting with a dot or a dash, at most 128 characters. */
export const POST_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** Why `postId` is not a safe post identifier, or null if it is. */
export function postIdProblem(postId: string): string | null {
  if (POST_ID.test(postId)) return null
  return (
    `«${postId}» is not a post identifier: it needs a folder name of letters, digits, «.», ` +
    '«_» and «-», starting with a letter or a digit'
  )
}
