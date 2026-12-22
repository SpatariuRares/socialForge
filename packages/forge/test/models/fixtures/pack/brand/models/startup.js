// A post about a company, in JavaScript: the carousel is the slides of copy.json, the reel always
// the hook, then the closing. Its slides and composition live in a module of the brand pack.
import { model } from '@social-forge/models'
import { composed, KINDS, REEL } from '../lib/startup.mjs'

export const MODEL = model({
  name: 'startup',
  carousel: (post) => post.get('slides'),
  reel: () => REEL.map((slide) => new Map(slide)),
  compose: composed,
  kinds: KINDS,
})
