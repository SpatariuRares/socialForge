/**
 * The checks run before a post is queued, one set for every queue store
 * (the local folder, R2). Pure: they read nothing, every fact comes in the
 * arguments. A problem blocks the scheduling; a warning only informs.
 */
import type { Format, Readiness } from '../../../shared/calendar'
import { samePost } from '../../../shared/postIdentity'
import type { SchedulingConfig } from './config'

/** The post to schedule, in one format, at one moment, with what its files say. */
export interface ScheduleCandidate {
  /** The post folder, as the calendar names it. */
  cf: string
  format: Format
  /** The state folder of its content post; undefined when none matches. */
  readiness?: Readiness
  /** Whether a source already published this post in this format. */
  published: boolean
  /** The slot: an ISO 8601 moment with its offset. */
  at: string
  /** The whole caption; undefined when the post has none. */
  caption?: string
  /** The names of the files in the post's rendered folder. */
  rendered: string[]
}

/** An item already in the queue. */
export interface QueuedMoment {
  id: string
  /** The post folder of the item, `''` when it has none. */
  cf: string
  format: Format
  at: string
  /** Whether `published.json` records an outcome for it. */
  published: boolean
}

export interface CheckResult {
  problems: string[]
  warnings: string[]
}

/** Instagram's limits on a caption and a carousel. */
export const MAX_CAPTION_CHARACTERS = 2200
export const MAX_HASHTAGS = 30
export const MAX_SLIDES = 10

/** A rendered slide, as ReelForge names it: `post-<n>.jpg`, or `post-<n>.mp4` for an animated one. */
const SLIDE = /^post-(\d+)\.(jpg|mp4)$/
const HASHTAG = /#[\p{L}\p{N}_]+/gu

/** The calendar format of a queue item: `reel`, else a carousel with 2 or more files and an image with one. */
export function queueFormat(kind: 'reel' | 'post', files: number): Format {
  return kind === 'reel' ? 'reel' : files === 1 ? 'image' : 'carousel'
}

/**
 * The files a format publishes, among the rendered `names`, in publishing
 * order: `reel.mp4`, `image.jpg`, or the slides by their number (post-10
 * after post-2). Missing files are left out: `scheduleChecks` reports them.
 */
export function mediaFiles(format: Format, names: string[]): string[] {
  if (format === 'reel') return names.includes('reel.mp4') ? ['reel.mp4'] : []
  if (format === 'image') return names.includes('image.jpg') ? ['image.jpg'] : []
  return names
    .filter((name) => SLIDE.test(name))
    .sort((a, b) => slideNumber(a) - slideNumber(b) || a.localeCompare(b))
}

const slideNumber = (name: string) => Number(SLIDE.exec(name)?.[1])

/** Every check: the post's (`postChecks`) and the slot's (`slotChecks`). */
export function scheduleChecks(candidate: ScheduleCandidate, queue: QueuedMoment[], config: SchedulingConfig, now: Date): CheckResult {
  const post = postChecks(candidate, queue)
  const slot = slotChecks(candidate, queue, config, now)
  return { problems: [...post, ...slot.problems], warnings: slot.warnings }
}

/** What blocks the post whatever its slot: its state, its files and its caption. */
export function postChecks(candidate: ScheduleCandidate, queue: QueuedMoment[]): string[] {
  const problems: string[] = []
  const { readiness, format } = candidate
  if (readiness !== 'approved') {
    problems.push(
      readiness === undefined
        ? 'The post is not approved: no approved content folder matches it.'
        : `The post is not approved: its content is ${readiness === 'draft' ? 'a draft' : readiness}.`,
    )
  }
  const same = queue.filter((item) => item.format === format && samePost(item.cf, candidate.cf))
  if (candidate.published || same.some((item) => item.published)) problems.push(`Already published as a ${format}.`)
  else if (same.length > 0) problems.push(`Already queued as a ${format}: item ${same.map((item) => item.id).join(', ')}.`)
  problems.push(...fileProblems(format, candidate.rendered))
  problems.push(...caseProblems(format, candidate.rendered))
  problems.push(...captionProblems(candidate.caption))
  return problems
}

function fileProblems(format: Format, names: string[]): string[] {
  if (format !== 'carousel') {
    const file = format === 'reel' ? 'reel.mp4' : 'image.jpg'
    return names.includes(file) ? [] : [`A rendered file is missing: ${file}.`]
  }
  const slides = mediaFiles(format, names)
  if (slides.length === 0) return ['A rendered file is missing: no slides (post-1.jpg).']
  const numbers = slides.map(slideNumber)
  if (numbers.some((number, index) => number !== index + 1)) {
    return [`The slides are not post-1 to post-N in order: found ${numbers.map((number) => `post-${number}`).join(', ')}.`]
  }
  if (slides.length > MAX_SLIDES) return [`The slides are ${slides.length}: at most ${MAX_SLIDES}.`]
  // One file goes out as a single image: the publisher never sends a video as one.
  if (slides.length === 1 && slides[0].endsWith('.mp4')) {
    return [
      `The only slide, ${slides[0]}, is a video: a post with one file goes out as an image (.jpg). Add a slide, render it as post-1.jpg, or schedule the video as a reel.`,
    ]
  }
  return []
}

/**
 * Rendered files named in another case (`POST-1.JPG`). Studio reads only the
 * lower-case names, on every system: a case-insensitive disk (macOS, Windows)
 * would open them, a Linux one would not, so they are refused everywhere.
 */
function caseProblems(format: Format, names: string[]): string[] {
  const renames = names
    .filter((name) => name !== name.toLowerCase() && mediaFiles(format, [name.toLowerCase()]).length > 0)
    .map((name) => `${name} to ${name.toLowerCase()}`)
  return renames.length > 0 ? [`Rename ${renames.join(', ')}: Studio reads only lower-case file names.`] : []
}

/** The characters and hashtags of a caption, trimmed, as Instagram counts them against its limits. */
export function captionCounts(caption: string): { characters: number; hashtags: number } {
  const text = caption.trim()
  return { characters: [...text].length, hashtags: text.match(HASHTAG)?.length ?? 0 }
}

function captionProblems(caption: string | undefined): string[] {
  const text = caption?.trim() ?? ''
  if (text === '') return ['The caption is empty.']
  const problems: string[] = []
  const { characters, hashtags } = captionCounts(text)
  if (characters > MAX_CAPTION_CHARACTERS) problems.push(`The caption has ${characters} characters: at most ${MAX_CAPTION_CHARACTERS}.`)
  if (hashtags > MAX_HASHTAGS) problems.push(`The caption has ${hashtags} hashtags: at most ${MAX_HASHTAGS}.`)
  return problems
}

/** What the slot itself gives: in the past or taken (problems), spacing, quiet hours and the reel order (warnings). */
export function slotChecks(candidate: ScheduleCandidate, queue: QueuedMoment[], config: SchedulingConfig, now: Date): CheckResult {
  const problems: string[] = []
  const warnings: string[] = []
  const at = Date.parse(candidate.at)
  if (at <= now.getTime()) problems.push('The slot is in the past.')
  const taken = queue.filter((item) => Date.parse(item.at) === at)
  if (taken.length > 0) problems.push(`The slot is taken by item ${taken.map((item) => item.id).join(', ')}.`)

  const spacing = config.spacingMinutes * 60_000
  for (const item of queue) {
    const apart = Math.abs(Date.parse(item.at) - at)
    if (apart > 0 && apart < spacing) warnings.push(`Within ${spacingText(config.spacingMinutes)} of item ${item.id} (${item.at}).`)
  }
  if (config.quietHours && inWindow(localTime(candidate.at), config.quietHours)) {
    warnings.push(`In the quiet hours (${config.quietHours.from} to ${config.quietHours.to}).`)
  }
  return { problems, warnings }
}

function spacingText(minutes: number): string {
  return minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`
}

/** The `HH:MM` an ISO moment is written with, in its own offset. */
function localTime(at: string): string {
  return at.slice(11, 16)
}

function inWindow(time: string, window: { from: string; to: string }): boolean {
  return window.from < window.to ? time >= window.from && time < window.to : time >= window.from || time < window.to
}

export interface SlotOptions {
  /** The first day, `YYYY-MM-DD`. */
  from: string
  /** How many days from `from`. */
  days: number
  /** Minutes east of UTC on a day at a time. Defaults to this machine's time zone. */
  offset?: (date: string, time: string) => number
}

/**
 * The free slots for a post: each configured time of the days asked for,
 * written with the offset of that day, that is in the future, not taken and
 * raises no warning. None without configured times.
 */
export function suggestSlots(
  candidate: ScheduleCandidate,
  queue: QueuedMoment[],
  config: SchedulingConfig,
  now: Date,
  options: SlotOptions,
): string[] {
  const offset = options.offset ?? machineOffset
  const slots: string[] = []
  for (let day = 0; day < options.days; day++) {
    const date = addDays(options.from, day)
    for (const time of config.times) {
      const at = momentAt(date, time, offset(date, time))
      const { problems, warnings } = slotChecks({ ...candidate, at }, queue, config, now)
      if (problems.length === 0 && warnings.length === 0) slots.push(at)
    }
  }
  return slots
}

/** An ISO 8601 moment from a day, a time and an offset in minutes east of UTC (`Z` for none). */
export function momentAt(date: string, time: string, offsetMinutes: number): string {
  if (offsetMinutes === 0) return `${date}T${time}:00Z`
  const sign = offsetMinutes > 0 ? '+' : '-'
  const abs = Math.abs(offsetMinutes)
  return `${date}T${time}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

/** This machine's offset on a day at a time, in minutes east of UTC. */
export function machineOffset(date: string, time: string): number {
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = time.split(':').map(Number)
  return -new Date(year, month - 1, day, hours, minutes).getTimezoneOffset()
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

const pad = (value: number) => String(value).padStart(2, '0')
