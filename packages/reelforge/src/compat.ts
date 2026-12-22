/**
 * The shim in the place of one package's main, for that package's golden tests run through it
 * (REELFORGE_SHIM=1, test/compat.test.ts): `as('content')` takes the arguments and the Place of
 * forge-content's main and runs `reelforge` with that Place under `content`.
 */

import { appendFileSync } from 'node:fs'
import type { MediaProbe } from '@social-forge/media'
import { main, type Io, type Place } from './cli.ts'

/** REELFORGE_SHIM_LOG: a file where each run appends `<package>\t<argv>` (test/compat.mjs). */
function logged(name: string, argv: string[]): void {
  const log = process.env.REELFORGE_SHIM_LOG
  if (log) appendFileSync(log, `${name}\t${JSON.stringify(argv)}\n`)
}

const KEYS = { project: 'project', presenter: 'presenter', 'media-gen': 'mediaGen', 'reader-test': 'readerTest', content: 'content', compose: 'compose', render: 'render' } as const

/** The shim as the main of `name`. */
export function as(name: keyof typeof KEYS): (argv: string[], io: Io, place?: { cwd: string }) => Promise<number> {
  return (argv, io, place = { cwd: process.cwd() }) => {
    logged(name, argv)
    return main(argv, io, { cwd: place.cwd, [KEYS[name]]: place } as Place)
  }
}

/** The shim as forge-media's main, whose third argument is the probe. */
export function asMedia(): (argv: string[], io: Io, probe?: MediaProbe) => Promise<number> {
  return (argv, io, probe) => {
    logged('media', argv)
    return main(argv, io, { cwd: process.cwd(), ...(probe ? { media: probe } : {}) })
  }
}
