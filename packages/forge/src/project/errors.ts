/** The errors of the readers: each message is the one line a command prints before it stops. */

/** The configuration is missing, unreadable or lacks a field: the message says which. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}
