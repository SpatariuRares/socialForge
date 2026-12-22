/**
 * A reader test that cannot go on, in one message (ReelForge's ReaderTestError). A command prints
 * the message on stderr and exits with `code`, 1.
 */
export class ReaderTestError extends Error {
  readonly code = 1

  constructor(message: string) {
    super(message)
    this.name = 'ReaderTestError'
  }
}
