// Reads manifest.json with the queue contract's parser and item validation
// (contracts/queue/manifest.ts), which Studio uses too; this file only words
// the publisher's errors and warnings.
import { MANIFEST_VERSION, readItems, readManifestEntries, type ManifestRefusal, type QueueItem } from '../../../contracts/queue/manifest'

export type { Kind, QueueItem } from '../../../contracts/queue/manifest'

export type ManifestRead =
  | { ok: true; items: QueueItem[]; warnings: string[] }
  | { ok: false; error: string }

function refusal(reason: ManifestRefusal, version: unknown): string {
  switch (reason) {
    case 'not-json':
      return 'manifest.json is not valid JSON'
    case 'not-an-object':
      return 'manifest.json is not an object'
    case 'no-version':
      return `manifest.json has no version, the publisher reads version ${MANIFEST_VERSION}`
    case 'unknown-version':
      return `manifest.json: version ${JSON.stringify(version)} is not supported, the publisher reads version ${MANIFEST_VERSION}`
    case 'items-not-a-list':
      return 'manifest.json: items is not a list'
  }
}

/**
 * Parse the text of manifest.json. Not JSON, no supported version or no item
 * list refuses the whole manifest; an invalid item is skipped with a warning,
 * as Studio does.
 */
export function parseManifest(text: string): ManifestRead {
  const read = readManifestEntries(text)
  if (!read.ok) return { ok: false, error: refusal(read.reason, read.version) }
  const { items, skipped } = readItems(read.entries)
  return { ok: true, items, warnings: skipped.map(({ index, problem }) => `manifest.json: item ${index + 1} skipped, ${problem}`) }
}
