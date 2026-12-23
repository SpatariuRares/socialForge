/** The words of an error, whatever was thrown. */
export const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))
