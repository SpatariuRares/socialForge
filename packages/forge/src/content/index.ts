/**
 * @social-forge/content: the offline core of the ReelForge engine on a post (ReelForge 0.16.0):
 * `check` with the project checks, the Claude Code plugin hook, the Handoff contract, the
 * delivery, the timing of the reel Scene Plan, the facts of a post and the moves between the
 * states. The render and git plug in through `Renderer` and `onTransition` (README of
 * contracts/content).
 */

export * as assetsCheck from './assets-check.ts'
export { checked, type CheckOptions } from './check.ts'
export * as checks from './checks.ts'
export { main, USAGE, type Io, type Place } from './cli.ts'
export * as delivery from './delivery.ts'
export { ContentError, DeliveryError, FactsError, HandoffError } from './errors.ts'
export * as facts from './facts.ts'
export * as handoff from './handoff.ts'
export * as hook from './hook.ts'
export * as plans from './plans.ts'
export * as postFormats from './post-formats.ts'
export * as publication from './publication.ts'
export * as reelChecks from './reel-checks.ts'
export { CAPTION, NO_RENDERER, PARTS, type Renderer } from './renderer.ts'
export { textRules, type TextRules } from './rules.ts'
export * as states from './states.ts'
export type { Move, OnTransition, Transition } from './states.ts'
export { creativeSummary, outfitOf, slideKinds } from './summary.ts'
