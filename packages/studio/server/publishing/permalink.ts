/**
 * Instagram permalinks, `https://www.instagram.com/<path>/<shortcode>/`, as
 * publication.json records them and as the Instagram API returns them. The
 * path (`p`, `reel`, `reels`, `tv`) can differ for the same media: the
 * shortcode identifies it.
 */
const PERMALINK = /^https:\/\/www\.instagram\.com\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)(\/?)/

export interface Permalink {
  /** The path segment before the shortcode: `p`, `reel`, `reels` or `tv`. */
  path: string
  shortcode: string
  /** True when the URL is exactly `https://www.instagram.com/<path>/<shortcode>/`. */
  canonical: boolean
}

/** Read an Instagram permalink; undefined when the value is not one. */
export function parsePermalink(url: unknown): Permalink | undefined {
  if (typeof url !== 'string') return undefined
  const match = PERMALINK.exec(url)
  if (!match) return undefined
  return { path: match[1], shortcode: match[2], canonical: match[3] === '/' && match[0].length === url.length }
}
