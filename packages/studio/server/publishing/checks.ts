/**
 * Checks shared by the sources: which formats exist. What a real day is and
 * how a folder name carries a date live in `shared/postIdentity`.
 */
import { FORMATS, type Format } from '../../shared/calendar'

/** Whether a value is one of the contract formats. */
export function isFormat(value: unknown): value is Format {
  return (FORMATS as readonly unknown[]).includes(value)
}

/** A non-empty list of contract formats, else undefined. */
export function validFormats(value: unknown): Format[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  return value.every(isFormat) ? value : undefined
}
