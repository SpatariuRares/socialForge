/**
 * The whole media of a post, as the preview shows it before approval
 * (the body of `GET /api/post-media`): every slide, the reel and the caption.
 */
import type { Format } from './calendar'

/** A media file the browser loads from `/api/media`, by the post folders and a file name, never a path. */
export interface MediaFile {
  /** The rendered file name, `post-3.jpg`, `reel.mp4`, `image.jpg`. */
  file: string
  url: string
  kind: 'image' | 'video'
}

/** One carousel slide, numbered from 1. A slide that cannot be shown carries its problem and no file. */
export interface MediaSlide {
  number: number
  media?: MediaFile
  problem?: string
}

/**
 * Every format carries `renderedAt`, the render version: the modification
 * time (ISO 8601, UTC) of its newest rendered file, so the owner can tell
 * whether the slides shown are the latest render. Undefined without files.
 */
export type FormatMedia = (
  | { format: 'carousel'; slides: MediaSlide[]; problem?: string }
  | {
      format: 'reel'
      video?: MediaFile
      /** The moment of the reel's cover, in milliseconds (ReelForge's `handoff.json`); undefined for the first frame. */
      coverMs?: number
      problem?: string
    }
  | { format: 'image'; image?: MediaFile; problem?: string }
) & { renderedAt?: string }

export interface CaptionMedia {
  text: string
  characters: number
  hashtags: number
  maxCharacters: number
  maxHashtags: number
}

export interface PostMedia {
  /** The post's own format first, then the other formats its rendered folder holds. */
  formats: FormatMedia[]
  /** The whole caption; undefined when the post has none. */
  caption?: CaptionMedia
}

/** The URL of a post's media for the post folders (`cf` and those of `alsoIn`) and its format. */
export function postMediaUrl(cfs: string[], format: Format): string {
  const query = new URLSearchParams(cfs.map((cf) => ['cf', cf]))
  query.set('format', format)
  return `/api/post-media?${query}`
}

/** The URL of the plan B export of a post: a ZIP of its slides in order, or its reel or image. */
export function exportUrl(cfs: string[], format: Format): string {
  const query = new URLSearchParams(cfs.map((cf) => ['cf', cf]))
  query.set('format', format)
  return `/api/export?${query}`
}
