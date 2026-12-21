/**
 * The publishing options of a queue item (contracts/queue/, `options` of a
 * manifest item), as the publisher sends them to Meta: alt text per image,
 * collaborators, a location, and for reels the cover frame, a cover image and
 * share to feed. Items queued before them have none. Which options are valid
 * is the queue contract's rule (contracts/queue/options.ts), the publisher's
 * own; Studio does not write `cover_url` yet.
 */
import { optionsProblem as contractProblem } from '../../../contracts/queue/options'

export { MAX_ALT_TEXT, MAX_COLLABORATORS, type PublishingOptions } from '../../../contracts/queue/options'

/** Why `options` are not valid for a `kind` item of `files` files, or undefined when they are or there are none. */
export function optionsProblem(options: unknown, kind: 'reel' | 'post', files: number): string | undefined {
  return contractProblem(options, kind, files) ?? undefined
}

/**
 * Options as a person typed them, cleaned up: text trimmed, `@` dropped from
 * usernames, blank entries removed, a blank alt text `null`, and empty
 * options left out. Anything that is not of the expected type is kept as it
 * is, for `optionsProblem` to refuse. `videos` marks the files that are
 * videos: their alt text is always `null`.
 */
export function cleanOptions(input: unknown, videos: boolean[] = []): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input
  const options: Record<string, unknown> = { ...(input as Record<string, unknown>) }
  if (Array.isArray(options.alt_text)) {
    const texts = options.alt_text.map((text, index) => {
      if (videos[index]) return null
      if (typeof text !== 'string') return text ?? null
      return text.trim() === '' ? null : text.trim()
    })
    options.alt_text = texts.every((text) => text === null) ? undefined : texts
  }
  if (Array.isArray(options.collaborators)) {
    const names = options.collaborators.map((name) => (typeof name === 'string' ? name.trim().replace(/^@/, '') : name)).filter((name) => name !== '')
    options.collaborators = names.length === 0 ? undefined : names
  }
  if (typeof options.location_id === 'string') options.location_id = options.location_id.trim() || undefined
  for (const key of Object.keys(options)) if (options[key] === undefined || options[key] === null) delete options[key]
  return options
}
