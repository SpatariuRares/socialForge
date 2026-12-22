/**
 * A command of the engine that cannot go on, in one message: ReelForge's `sys.exit(<message>)`
 * and the errors it turns into one (HandoffError, DeliveryError, StateError, FactsError). A command
 * prints the message on stderr and exits with `code`, 1 unless said otherwise (3: project checks
 * that could not run).
 */
export class ContentError extends Error {
  readonly code: number

  constructor(message: string, code = 1) {
    super(message)
    this.name = 'ContentError'
    this.code = code
  }
}

/** The Handoff contract of a post cannot be resolved or validated (ReelForge's HandoffError). */
export class HandoffError extends ContentError {
  constructor(message: string) {
    super(message)
    this.name = 'HandoffError'
  }
}

/** The delivery is not ready: one problem per line (ReelForge's DeliveryError). */
export class DeliveryError extends ContentError {
  constructor(message: string) {
    super(message)
    this.name = 'DeliveryError'
  }
}

/** The facts cannot be written: nothing was written (ReelForge's FactsError). */
export class FactsError extends ContentError {
  constructor(message: string) {
    super(message)
    this.name = 'FactsError'
  }
}
