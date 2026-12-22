/** The text rules shared by the blocks that the configuration needs: the shape of a hashtag
 * (ReelForge's texts.py, HASHTAG). Python's `\w` is every letter, digit and «_» of Unicode. */

/** A hashtag, in the caption and among the fixed ones of the brand pack: «#word». */
export const HASHTAG = /^#[\p{L}\p{N}_]+$/u

/** HASHTAG.fullmatch(tag) */
export function isHashtag(tag: string): boolean {
  return HASHTAG.test(tag)
}
