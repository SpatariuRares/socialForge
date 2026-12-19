import { wholeNumberFromEnv } from '../env'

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
    postsPerDay: wholeNumberFromEnv(env, 'STUDIO_POSTS_PER_DAY', 1, 1),
    reelQuota: wholeNumberFromEnv(env, 'STUDIO_REEL_QUOTA', 2, 0),
  }
}
