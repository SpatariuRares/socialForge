// «hook»: the cover of a post about a company; in the reel it stays as long as it takes to read
// the hook, from 3 to 4 seconds, with a pop when the place lands.
import { block, readingScene, sound, variable } from '@social-forge/models'

export const BLOCK = block({
  name: 'hook',
  theme: 'lime',
  once: true,
  variables: [variable('hook_lead', 'The hook before the place', 'Bags that become backpacks? In ')],
  poses: ['think', 'present'],
  seconds: (slide, post) => readingScene(post.get('hook_text'), [3n, 4n]),
  sounds: [sound('sfx-place', 'assets/sfx/pop.mp3', 0.72, 0.7, { at: 1.35 })],
})
