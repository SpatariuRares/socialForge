import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The queue contract shared with the publisher, at the repository root (contracts/queue/). */
export const queueContractDir = fileURLToPath(new URL('../../../contracts/queue/', import.meta.url))

/** Copy a contract example, `valid/<file>` or `invalid/<file>`, into a queue folder under the name the queue uses. */
export async function useQueueExample(example: string, queueDir: string, as: 'manifest.json' | 'published.json') {
  await copyFile(join(queueContractDir, 'examples', example), join(queueDir, as))
}
