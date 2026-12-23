import { Problem } from '../problem.ts'

/** Why there are no notes, in one line for the page. The terminal never shows it. */
export class DirectorError extends Problem {
  override name = 'DirectorError'

  constructor(italian: string) {
    super(italian, italian)
  }
}
