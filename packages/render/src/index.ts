/**
 * @social-forge/render: the HyperFrames render of a ReelForge post (ReelForge 0.16.0's render.py,
 * renderer.py and hyperframes.py): the projects of its formats from their Scene Plans, the check,
 * the reel as MP4, the slides and the image as JPEG, the caption and handoff.json. `HyperFrames`
 * is the Renderer packages/content and packages/compose plug in (README of contracts/render).
 */

export { main, USAGE, type Io, type Place } from './cli.ts'
export { RenderError } from './errors.ts'
export { timeFrame } from './frame.ts'
export * as hyperframes from './hyperframes.ts'
export * as pages from './pages.ts'
export { clearSlides, download, HyperFrames, type RenderPlace } from './renderer.ts'
export * as staging from './staging.ts'
