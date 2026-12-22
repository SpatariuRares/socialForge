/**
 * @social-forge/compose: the Scene Plans of a post (ReelForge's compose.py and plans.py), its
 * cover, the reference of the example projects (reference.py), the staging of the Three.js models
 * (three/__init__.py) and the commands sync, reference and three, with the render as a seam.
 */

export * as compose from './compose.ts'
export {
  carouselPlan,
  carouselSeconds,
  carouselTotal,
  effect,
  imagePlan,
  MUSIC,
  ownReelPlan,
  reelPlan,
  scored,
  SLIDE_SECONDS,
  UNDER_VOICEOVER,
  VOICEOVER,
  WHOOSH,
  type CarouselPlan,
  type CaptionGroup,
  type CarouselSlide,
  type Cover,
  type FootageTrack,
  type ImagePlan,
  type Overlay,
  type ReelCut,
  type ReelPlan,
  type ReelScene,
  type Sources,
  type TalkingScene,
  type Voiceover,
  type Word,
} from './compose.ts'
export * as plans from './plans.ts'
export type { PlanOptions, PostPlans } from './plans.ts'
export { coverArt, NO_ART, stageCover, type Art } from './cover.ts'
export * as reference from './reference.ts'
export * as three from './three.ts'
export { NO_RENDERER, type PrepareOptions, type Renderer } from './renderer.ts'
export { ComposeError } from './errors.ts'
export { main, sync, USAGE, type Io, type Place } from './cli.ts'
