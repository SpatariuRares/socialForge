/**
 * What the brand pack gives a reel besides its blocks (ReelForge's assets.py): here the size of
 * the hook of the cover. The music track (`music`, which probes the tracks) is the engine's.
 */

import { len, type Py } from './py.ts'

/** Beyond this, at 100 px the hook of the cover goes over four lines: it drops to 88 px. */
export const HOOK_CHARS = 58

/** The size of the hook of the cover, in px: smaller for long hooks. */
export function hookSize(hook: Py): bigint {
  return len(hook) <= HOOK_CHARS ? 100n : 88n
}
