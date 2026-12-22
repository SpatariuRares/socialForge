/** The stop of a compose command: its message is the one line printed on stderr before exit
 * code 1 (`code` 2 for a usage error). */
export class ComposeError extends Error {
  readonly code: number

  constructor(message: string, code = 1) {
    super(message)
    this.name = new.target.name
    this.code = code
  }
}
