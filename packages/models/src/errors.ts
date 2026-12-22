/**
 * A stop of the models: ReelForge's `sys.exit(<message>)` in compose, in a block or in model_of
 * (the rules a post breaks, a missing field, an unknown model). The message is ReelForge's,
 * unchanged; a command prints it on stderr and exits with `code`, 1.
 *
 * A brand pack module gets this package through the loader, which may evaluate a second copy of
 * it: `instanceof ModelsError` holds for an error of any copy (a shared symbol marks it).
 */
const STOP = Symbol.for('@social-forge/models.ModelsError')

export class ModelsError extends Error {
  readonly code = 1
  readonly [STOP] = true

  constructor(message: string) {
    super(message)
    this.name = 'ModelsError'
  }

  static override [Symbol.hasInstance](value: unknown): boolean {
    return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[STOP] === true
  }
}
