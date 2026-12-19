/**
 * A whole number from an environment variable: `fallback` when it is not
 * set, else a value of `min` or more written with digits only. Throws on
 * anything else.
 */
export function wholeNumberFromEnv(env: NodeJS.ProcessEnv, variable: string, fallback: number, min: number): number {
  const raw = env[variable]?.trim()
  if (!raw) return fallback
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN
  if (!(value >= min)) throw new Error(`${variable} must be a whole number of ${min} or more, got "${raw}"`)
  return value
}
