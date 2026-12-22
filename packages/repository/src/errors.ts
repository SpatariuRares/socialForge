/** A stop of the repository: one line on stderr and `code` (1). */
export class RepositoryError extends Error {
  override name = 'RepositoryError'
  readonly code: number

  constructor(message: string, code = 1) {
    super(message)
    this.code = code
  }
}
