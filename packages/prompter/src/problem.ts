/**
 * Something the author has to know. `message` is one English line, for the terminal; `italian` a line for the page,
 * which says what to do. Only what can reach the page needs it.
 */
export class Problem extends Error {
  readonly italian: string | undefined

  constructor(message: string, italian?: string) {
    super(message)
    this.italian = italian
  }
}

/** The words of an error, whatever was thrown. */
export const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** An error as the page shows it. One that nobody foresaw has only its own words. */
export const inItalian = (error: unknown): string =>
  (error instanceof Problem ? error.italian : undefined) ?? `Errore imprevisto: ${reason(error)}.`
