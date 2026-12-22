/** The stop of a command: its message is the one line printed on stderr before exit code 1. */
export class PresenterError extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}
