/**
 * Copertina («cover»): the first slide of an explainer. The background art of the brand pack, the
 * presenter waving and the hook, on lime; in the reel the answer of the hook comes in one word at
 * a time. Always the first.
 */

import { block, sound, variable } from './block.ts'

/** In the reel the cover always lasts 3 seconds, whatever the hook. */
export const SECONDS = 3n

export const BLOCK = block({
  name: 'cover',
  once: true,
  variables: [
    variable('hook_text', '{{text:label_hook_text}}', 'Equity, stock option, vesting? Tre parole, zero panico.'),
    variable('emoji', '{{text:label_topic_emoji}}', '📚'),
    variable('tag_hook', '{{text:label_tag_hook}}', '{{text:tag_hook}}'),
  ],
  poses: ['greet'],
  seconds: () => SECONDS,
  // The «pop» of the sticker.
  sounds: [sound('sfx-sticker', '', 0.72, 0.7, { at: 2.2, role: 'sticker' })],
})
