// The collector's status file, analytics/status.json in the profile's
// private bucket: why the collection stopped, what the owner must do, and
// for a rate limit when it resumes. The collector is its only writer;
// Studio reads it and shows it (README.md "The status file").
import { isMediaId, isMoment, isObject } from './follow'

export const STATUS_KEY = 'analytics/status.json'
export const STATUS_VERSION = 1

/** The permission the Insights calls need beside instagram_business_basic. */
export const INSIGHTS_PERMISSION = 'instagram_business_manage_insights'

export const STATUS_STATES = ['ok', 'permission', 'token', 'rate-limited'] as const
export type StatusState = (typeof STATUS_STATES)[number]

export interface CollectorStatus {
  version: typeof STATUS_VERSION
  /** `ok` while collecting; otherwise what stopped the last run. */
  state: StatusState
  /** When this state began: unchanged while it lasts. */
  since: string
  /** What happened, without the token. Absent when `ok`. */
  message?: string
  /** What the owner must do. Absent when `ok`. */
  action?: string
  /** The missing permission (`permission`). */
  permission?: string
  /** Meta's error code and subcode, when Instagram gave them. */
  code?: number
  subcode?: number
  /** `rate-limited`: no call is made before this moment; the first run after it resumes. */
  resume_after?: string
  /** The media Instagram refused alone in the last run (code 10), skipped for that run while the others were collected. */
  media?: MediaProblem[]
}

/** A media whose Insights Instagram refused on its own: the collection of the others goes on. */
export interface MediaProblem {
  /** The media id. */
  id: string
  /** Meta's error code, when Instagram gave it (10). */
  code?: number
  /** What happened, without the token. */
  message: string
}

/** `text` with the value of any `access_token` query parameter replaced: a URL holding the token is never shown. */
export const scrubToken = (text: string) => text.replace(/access_token=[^&\s"'<>]*/g, 'access_token=[token]')

/** The status file in `text`, or why it is refused. */
export function readStatus(text: string): { ok: true; status: CollectorStatus } | { ok: false; reason: string } {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not valid JSON' }
  }
  if (!isObject(body)) return { ok: false, reason: 'not an object' }
  if (body.version !== STATUS_VERSION) return { ok: false, reason: `unknown version ${JSON.stringify(body.version)}` }
  if (!STATUS_STATES.includes(body.state as StatusState)) return { ok: false, reason: '`state` is not one of ok, permission, token, rate-limited' }
  if (!isMoment(body.since)) return { ok: false, reason: '`since` is not an ISO 8601 moment with its offset' }
  for (const field of ['message', 'action', 'permission'] as const)
    if (body[field] !== undefined && typeof body[field] !== 'string') return { ok: false, reason: `\`${field}\` is not a string` }
  for (const field of ['code', 'subcode'] as const)
    if (body[field] !== undefined && !Number.isInteger(body[field])) return { ok: false, reason: `\`${field}\` is not an integer` }
  if (body.state !== 'ok' && (typeof body.message !== 'string' || typeof body.action !== 'string'))
    return { ok: false, reason: `state ${body.state} has no \`message\` and \`action\`` }
  if (body.state === 'rate-limited' && !isMoment(body.resume_after)) return { ok: false, reason: 'state rate-limited has no `resume_after` moment' }
  if (body.media !== undefined) {
    if (!Array.isArray(body.media)) return { ok: false, reason: '`media` is not a list' }
    for (const [index, problem] of body.media.entries()) {
      const name = `media problem ${index + 1}`
      if (!isObject(problem)) return { ok: false, reason: `${name} is not an object` }
      if (!isMediaId(problem.id)) return { ok: false, reason: `${name} has no media \`id\`` }
      if (typeof problem.message !== 'string') return { ok: false, reason: `${name} has no \`message\`` }
      if (problem.code !== undefined && !Number.isInteger(problem.code)) return { ok: false, reason: `${name} has a \`code\` that is not an integer` }
    }
  }
  return { ok: true, status: body as unknown as CollectorStatus }
}
