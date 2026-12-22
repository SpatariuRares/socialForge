/** The stop of the render: its message is what ReelForge's `sys.exit(<message>)` prints on stderr
 * (one line, or the lines of a check), before exit code `code` (1; 2 for a usage error; 3 for
 * checks after the render that could not run). */
export class RenderError extends Error {
  readonly code: number

  constructor(message: string, code = 1) {
    super(message)
    this.name = new.target.name
    this.code = code
  }
}
