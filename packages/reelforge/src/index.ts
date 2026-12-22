/**
 * @social-forge/reelforge: ReelForge 0.16.0's `reelforge` command line on the packages of this
 * repository (commands.ts says which runs what), its USAGE byte for byte, and the version `info`
 * reports.
 */

export { main, matched, type Io, type Place } from './cli.ts'
export { ALIASES, COMMANDS, NOT_PORTED, NOT_PORTED_MODULES, OTHER_ALIASES, type Target } from './commands.ts'
export { INIT_HELP, PROVIDER_USAGE, THREE_USAGE, USAGE, VARIANTS_USAGE } from './usage.ts'
export { VERSION } from './version.ts'
