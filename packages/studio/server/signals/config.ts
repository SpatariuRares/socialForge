export interface SignalsConfig {
  /** The target of posts per day that empty days are measured against. */
  postsPerDay: number
  /** The soft target of reels per Monday-to-Sunday week. */
  reelQuota: number
}

/**
 * The signal targets, from environment variables:
 *
 * - `STUDIO_POSTS_PER_DAY`: posts per day, default 1, at least 1;
 * - `STUDIO_REEL_QUOTA`: reels per week, default 2, at least 0.
 *
 * Throws on a value that is not a whole number in range.
 */
export function signalsConfigFromEnv(env: NodeJS.ProcessEnv): SignalsConfig {
  return {
    postsPerDay: wholeNumber(env, 'STUDIO_POSTS_PER_DAY', 1, 1),
    reelQuota: wholeNumber(env, 'STUDIO_REEL_QUOTA', 2, 0),
  }
}

function wholeNumber(env: NodeJS.ProcessEnv, variable: string, fallback: number, min: number): number {
  const raw = env[variable]?.trim()
  if (!raw) return fallback
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN
  if (!(value >= min)) throw new Error(`${variable} must be a whole number of ${min} or more, got "${raw}"`)
  return value
}
