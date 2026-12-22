import { readFileSync } from 'node:fs'

/** The version of this package, the one `reelforge info` reports as the engine: it starts at
 * ReelForge's 0.16.0, the command line it reproduces. */
export const VERSION: string = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version
