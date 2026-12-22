// Chiusura («closing»), the block of ReelForge's test brand pack (tests/fixture/brand/blocks/closing)
// in TypeScript: the last slide of an explainer, the «follow us» with the presenter cheering, on
// `tenue`. Always the last.
import { block, sound } from '@social-forge/models'

// In the reel the closing always lasts 3 seconds.
const SECONDS = 3n

export const BLOCK = block({
  name: 'closing',
  once: true,
  poses: ['celebrate'],
  seconds: () => SECONDS,
  // The «pop» of the closing.
  sounds: [sound('sfx-end', '', 0.72, 0.7, { at: 0.4, role: 'sticker' })],
})
