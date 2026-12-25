/**
 * The calendar reminders of the posts still to come: which posts have one
 * and the iCalendar file (RFC 5545) that Google Calendar, Apple Calendar and
 * Outlook import. One event per post, with the whole caption as its description.
 */
import type { CalendarPost } from './calendar'
import { browserKey } from './postIdentity'
import { postState } from './postStates'
import { offsetIn } from './timeZone'

/** How long an event with a time lasts, in minutes. */
const EVENT_MINUTES = 15

/**
 * Whether a post has a reminder: approved or in the queue, from today on. A
 * draft has none: its date is only an intent.
 */
export function hasReminder(post: CalendarPost, today: string): boolean {
  return post.date >= today && ['ready', 'queued', 'failed'].includes(postState(post))
}

/** The URL of the reminders file: every post with a reminder, or one. */
export function remindersUrl(postId?: string): string {
  return `/api/reminders.ics${postId === undefined ? '' : `?${new URLSearchParams({ post: postId })}`}`
}

/** What the event asks for. The caption is alone in the description, so it can be copied whole: the state is said here. */
function title(post: CalendarPost): string {
  const state = postState(post)
  if (state === 'queued') return `Goes out: ${post.name}`
  if (state === 'failed') return `Failed, check it: ${post.name}`
  return `${post.overSlideLimit ? 'Publish by hand' : 'Publish'}: ${post.name}`
}

export interface Reminder {
  post: CalendarPost
  /** The whole caption, when the post has one. */
  caption?: string
}

/** The iCalendar file of `reminders`; the times of the posts are wall times in `timeZone`. */
export function remindersFile(reminders: Reminder[], timeZone: string | undefined, now: Date = new Date()): string {
  const seen = new Set<string>()
  const events = reminders.flatMap(({ post, caption }) => {
    // The same while the post moves to another day or enters the queue; a second post of the same name adds its day.
    const key = browserKey(post)
    const uid = seen.has(key) ? `${key}@${post.date}` : key
    seen.add(key)
    return [
      'BEGIN:VEVENT',
      `UID:${escapeText(`${encodeURIComponent(uid)}@social-forge-studio`)}`,
      `DTSTAMP:${utc(now.getTime())}`,
      ...when(post, timeZone),
      `SUMMARY:${escapeText(title(post))}`,
      ...(caption ? [`DESCRIPTION:${escapeText(caption)}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    ]
  })
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Social Forge//Studio//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR', '']
    .map(fold)
    .join('\r\n')
}

/** The moment of the post, or its whole day when it has no time: a time is never guessed. */
function when(post: CalendarPost, timeZone: string | undefined): string[] {
  const [year, month, day] = post.date.split('-').map(Number)
  if (post.time === undefined) {
    const date = (offset: number) => new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10).replaceAll('-', '')
    return [`DTSTART;VALUE=DATE:${date(0)}`, `DTEND;VALUE=DATE:${date(1)}`]
  }
  const [hours, minutes] = post.time.split(':').map(Number)
  const start = Date.UTC(year, month - 1, day, hours, minutes - offsetIn(timeZone, post.date, post.time))
  return [`DTSTART:${utc(start)}`, `DTEND:${utc(start + EVENT_MINUTES * 60_000)}`]
}

/** `20261221T170000Z` */
const utc = (instant: number) => new Date(instant).toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '')

const escapeText = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n')

/** A content line cut in lines of at most 75 bytes, never inside a character. */
function fold(line: string): string {
  const encoder = new TextEncoder()
  const lines: string[] = []
  let current = ''
  let bytes = 0
  for (const character of line) {
    const size = encoder.encode(character).length
    if (bytes + size > 75) {
      lines.push(current)
      current = ' '
      bytes = 1
    }
    current += character
    bytes += size
  }
  return [...lines, current].join('\r\n')
}
