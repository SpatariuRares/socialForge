/**
 * Chi («who»): the name of the company and what it does, in the tilted card, on `chiaro`. In the
 * reel the name slams in, the lines come one at a time and the key fact (`what_key`) gets the
 * highlighter, while the presenter explains and then points.
 */

import { div, item, str, sub, type Num, type Py } from '../py.ts'
import { readingScene } from '../texts.ts'
import { block, sound, variable } from './block.ts'

/** Name and what it does stay on screen long enough to be read, from 5 to 7.5 seconds. */
export const WHO_SECONDS = [5n, 7.5] as const

/** How long the «who» scene lasts, with the name and what it does. */
export function whoSeconds(who: Py): Num {
  return readingScene(who, WHO_SECONDS)
}

export const BLOCK = block({
  name: 'who',
  theme: 'chiaro',
  once: true,
  variables: [
    variable('name', '{{text:label_name}}', 'Pedalia'),
    variable('what', '{{text:label_what}}', 'Pedalia progetta borse da bici modulari che si agganciano in un gesto e passano dalla bici allo zaino senza attrezzi.'),
    variable('what_key', '{{text:label_what_key}}', 'in un gesto'),
    variable('emoji', '{{text:label_sector_emoji}}', '🚲'),
    variable('tag_who', '{{text:label_tag_who}}', '{{text:tag_who}}'),
  ],
  poses: ['explain', 'point'],
  seconds: (_slide, post) => whoSeconds(`${str(item(post, 'name'))} ${str(item(post, 'what'))}`),
  // The beat of the name and the one of the pose change.
  sounds: [sound('sfx-name', '', 2.1, 0.6, { at: 0.1, role: 'name' }), sound('sfx-pose', '', 0.72, 0.6, { at: 2.8, role: 'pose' })],
  // The presenter changes pose halfway between the card and the stamp: her sound follows.
  offsets: (seconds) => ({ 'sfx-pose': sub(div(seconds, 2n), 0.45) }),
})
