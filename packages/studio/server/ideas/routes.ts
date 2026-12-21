/**
 * The routes of the Idea Lake area: the ideas of a profile, read from the
 * notes of its ideas folder (ADR 0001; the `ideas` path of the profile's
 * Idea Lake paths, `server/setup/ideaLake.ts`) through the shared reader
 * (`readIdeasSource`). One idea is read and saved through the vault writer
 * (`vaultWriter.ts`), the one place that writes the notes. The bodies are
 * read by `requests.ts`, the ideas shown as `ideaView.ts` maps them.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { stat } from 'node:fs/promises'
import { IDEA_STAGES } from '../../shared/ideaStages'
import type { IdeaLakeData, IdeaRefusal, PostChoice } from '../../shared/ideaLake'
import type { IdeaLakePaths } from '../../shared/setup'
import { readJsonBody, refuseJsonWrite, sendJson, type AreaRoutes } from '../http'
import { readIdea, readIdeasSource } from '../publishing/ideaNotes'
import { isFolder } from '../setup/detect'
import { applyStageChange } from './applyStageChange'
import { captureRequest, captureNote } from './capture'
import { bodyWithHook, card, details, hasTitleTwin, sectionsOf } from './ideaView'
import { editNote } from './noteEdit'
import { REFUSAL_STATUS, saveNote, vaultRefusal, type NoteContext } from './noteSave'
import { linkedPosts, POSTS_FIELD } from './postLinks'
import { FIELD_KEYS, ideaUpdate, linksUpdate, stageChange } from './requests'
import { sectionMove } from './stageChange'
import { CHANGED_OUTSIDE_STUDIO, createVaultWriter, type VaultWriter } from './vaultWriter'

export const NO_IDEAS_FOLDER =
  "No ideas folder: set Ideas, the folder of the idea notes in your vault, in this profile's Settings (STUDIO_IDEAS for a profile set up by environment variables)."

/** The largest save Studio takes: a note's body and fields. */
const MAX_BODY = 2 * 1024 * 1024

const WHAT = 'The Idea Lake'

export interface IdeaLakeRouteOptions {
  /** The profile's today (its Publishing `today`): a save sets `updated` to it. */
  today: () => string
  /** The posts an idea can link (`postChoices` of `postLinks.ts`, over the profile's Publishing calendar); none without it. */
  postChoices?: () => Promise<PostChoice[]>
  /** Lets the ideas follow their posts before the list is read (`followPublishing.ts`); a failure leaves the list as it is. */
  follow?: () => Promise<void>
  /** The vault writer of the ideas folder, when the profile shares it; one of its own without it. */
  writer?: VaultWriter
}

/**
 * The Idea Lake routes of a profile, on the `ideas` folder of its Idea Lake `paths`:
 *
 * - `GET /api/ideas`: every idea, as the board shows them;
 * - `GET /api/ideas/note?path=<path>`: one idea, as the details panel edits it (`IdeaDetails`);
 * - `PUT /api/ideas/note` with an `IdeaUpdate`: saves fields and body to the note, if it is
 *   still at the version read; else 409 with the `changed-outside-studio` refusal. A new
 *   `section` moves the note to that section's folder (see `saveNote`);
 * - `GET /api/ideas/post-choices`: the posts an idea can link, `{ posts: PostChoice[] }`;
 * - `PUT /api/ideas/links` with an `IdeaLinksUpdate`: writes the linked post ids to the
 *   note's `reelforge`, refused like a save.
 * - `POST /api/ideas` with an `IdeaCapture`: creates the new idea's note (`capture.ts`).
 * - `POST /api/ideas/stage` with an `IdeaStageChange`: moves the idea to another stage with the
 *   answers the change asks (`stageQuestions`), as planned by `stageChange.ts`, moving its script
 *   note as `scriptMove.ts` names it; refused like a save, and when the script note is missing.
 */
export function ideaLakeRoutes(paths: IdeaLakePaths, options: IdeaLakeRouteOptions): AreaRoutes {
  const writer = options.writer ?? (paths.ideas ? createVaultWriter(paths.ideas, { vault: paths.vault }) : undefined)
  return async (request, response, url) => {
    if (url.pathname === '/api/ideas' && request.method === 'GET') {
      try {
        await options.follow?.().catch(() => undefined)
        sendJson(response, 200, await readLake(paths.ideas))
      } catch (error) {
        sendJson(response, 500, { error: `The ideas source cannot be read: ${(error as Error).message}` })
      }
      return true
    }
    if (url.pathname === '/api/ideas' && request.method === 'POST') {
      if (!writer || !(await ideasFolder(paths))) notConfigured(response)
      else await captureIdea(request, response, { writer, paths, today: options.today })
      return true
    }
    if (url.pathname === '/api/ideas/post-choices' && request.method === 'GET') {
      try {
        sendJson(response, 200, { posts: (await options.postChoices?.()) ?? [] })
      } catch (error) {
        sendJson(response, 500, { error: `The posts cannot be listed: ${(error as Error).message}` })
      }
      return true
    }
    const stage = url.pathname === '/api/ideas/stage' && request.method === 'POST'
    const links = url.pathname === '/api/ideas/links' && request.method === 'PUT'
    if (!stage && !links && url.pathname !== '/api/ideas/note') return false
    if (!stage && request.method !== 'GET' && request.method !== 'PUT') return false
    if (!writer || !(await ideasFolder(paths))) {
      notConfigured(response)
      return true
    }
    const context: NoteContext = { writer, paths, today: options.today }
    if (stage) await changeStage(request, response, context)
    else if (links) await saveLinks(request, response, context, options.postChoices)
    else if (request.method === 'GET') await readDetails(response, url.searchParams.get('path') ?? '', context)
    else await saveDetails(request, response, context)
    return true
  }
}

async function readDetails(response: ServerResponse, path: string, { writer, paths }: NoteContext): Promise<void> {
  const note = await writer.read(path)
  const idea = note && readIdea(path, note.markdown)
  if (!note || !idea) return notFound(response, path)
  sendJson(response, 200, details(idea, note, paths))
}

async function saveDetails(request: IncomingMessage, response: ServerResponse, context: NoteContext): Promise<void> {
  if (refuseJsonWrite(request, response, WHAT)) return
  const { writer, paths, today } = context
  const update = ideaUpdate(await readJsonBody(request, MAX_BODY))
  if (typeof update === 'string') return invalid(response, update)

  const note = await writer.read(update.path)
  const idea = note && readIdea(update.path, note.markdown)
  if (!note || !idea) return notFound(response, update.path)
  // A hook read from the body's bold lead line is written back to that line, not to gancio.
  const hook = update.fields?.hook
  const rewritten = hook === undefined ? undefined : bodyWithHook(idea, update.body ?? idea.body ?? '', hook)
  const lead = rewritten !== undefined
  const body = rewritten ?? update.body
  const fields = (Object.keys(FIELD_KEYS) as (keyof typeof FIELD_KEYS)[]).flatMap((field): [string, string][] =>
    update.fields?.[field] === undefined || (field === 'hook' && lead) ? [] : [[FIELD_KEYS[field], update.fields[field]!]],
  )
  const markdown = editNote(note.markdown, { fields: [...fields, ['updated', today()]], ...(body !== undefined && { body }) })
  if (markdown === undefined) return notFound(response, update.path)

  let to: string | undefined
  if (update.fields?.section !== undefined) {
    const { ideas } = await readIdeasSource(paths.ideas!)
    const sections = sectionsOf(ideas)
    const section = update.fields.section
    if (!sections.includes(section)) return unknownSection(response, section, sections)
    to = sectionMove(update.path, section)
    const noVault = to !== undefined && (await vaultRefusal(paths))
    if (noVault) return sendJson(response, noVault.status, noVault.refusal)
    if (to && hasTitleTwin(ideas, section, idea.title, update.path)) {
      return sendJson(response, 409, refusal('name-collision', `An idea named "${idea.title}" is already in ${section}: nothing was changed.`))
    }
  }

  const saved = await saveNote(context, update.path, markdown, update.version, to)
  if (!saved.ok) return sendJson(response, saved.status, saved.refusal)
  sendJson(response, 200, details(readIdea(saved.note.path, saved.note.markdown)!, saved.note, paths))
}

async function changeStage(request: IncomingMessage, response: ServerResponse, context: NoteContext): Promise<void> {
  if (refuseJsonWrite(request, response, WHAT)) return
  const change = stageChange(await readJsonBody(request, MAX_BODY))
  if (typeof change === 'string') return invalid(response, change)

  const note = await context.writer.read(change.path)
  const idea = note && readIdea(change.path, note.markdown)
  if (!note || !idea) return notFound(response, change.path)
  if (note.version !== change.version) return sendJson(response, 409, refusal('changed-outside-studio', CHANGED_OUTSIDE_STUDIO))
  const saved = await applyStageChange(context, note, idea, change.stage, change.answers)
  if (!saved.ok) return sendJson(response, saved.status, saved.refusal)
  sendJson(response, 200, details(readIdea(saved.note.path, saved.note.markdown)!, saved.note, context.paths))
}

/** Writes the posts an idea links to its `reelforge`, through the vault writer, as a save does. */
async function saveLinks(request: IncomingMessage, response: ServerResponse, context: NoteContext, choices: (() => Promise<PostChoice[]>) | undefined): Promise<void> {
  if (refuseJsonWrite(request, response, WHAT)) return
  const { writer, paths, today } = context
  const update = linksUpdate(await readJsonBody(request, MAX_BODY))
  if (typeof update === 'string') return invalid(response, update)

  const note = await writer.read(update.path)
  const idea = note && readIdea(update.path, note.markdown)
  if (!note || !idea) return notFound(response, update.path)
  // A post already linked stays linkable even when it is gone; a new one must be a post of the profile.
  const linked = new Set(linkedPosts(idea.fields[POSTS_FIELD]))
  const added = update.posts.filter((id) => !linked.has(id))
  if (added.length > 0) {
    const known = new Set(((await choices?.()) ?? []).map((choice) => choice.id))
    const unknown = added.filter((id) => !known.has(id))
    if (unknown.length > 0) return invalid(response, `No post folder or candidate ${unknown.map((id) => `"${id}"`).join(', ')}`)
  }
  const markdown = editNote(note.markdown, { fields: [[POSTS_FIELD, update.posts], ['updated', today()]] })
  if (markdown === undefined) return notFound(response, update.path)

  const saved = await saveNote(context, update.path, markdown, update.version)
  if (!saved.ok) return sendJson(response, saved.status, saved.refusal)
  sendJson(response, 200, details(readIdea(update.path, markdown)!, saved.note, paths))
}

async function captureIdea(request: IncomingMessage, response: ServerResponse, { writer, paths, today }: NoteContext): Promise<void> {
  if (refuseJsonWrite(request, response, WHAT)) return
  const capture = captureRequest(await readJsonBody(request, MAX_BODY))
  if (typeof capture === 'string') return invalid(response, capture)

  const source = await readIdeasSource(paths.ideas!)
  const sections = sectionsOf(source.ideas)
  if (!sections.includes(capture.section)) return unknownSection(response, capture.section, sections)
  const collision = refusal('name-collision', `An idea named "${capture.title}" already exists in ${capture.section}: nothing was written.`)
  if (hasTitleTwin(source.ideas, capture.section, capture.title)) return sendJson(response, 409, collision)

  const { path, markdown } = captureNote(capture, today())
  const written = await writer.create(path, markdown)
  if (!written.ok) return written.code === 'exists' ? sendJson(response, REFUSAL_STATUS.exists, collision) : sendJson(response, REFUSAL_STATUS['not-found'], refusal('not-found', written.error))
  sendJson(response, 201, details(readIdea(path, markdown)!, written.note, paths))
}

const refusal = (code: IdeaRefusal['code'], error: string): IdeaRefusal => ({ code, error })
const invalid = (response: ServerResponse, error: string) => sendJson(response, 400, refusal('invalid', error))
const notFound = (response: ServerResponse, path: string) => sendJson(response, 404, refusal('not-found', `No idea note at ${path}`))
const notConfigured = (response: ServerResponse) => sendJson(response, 404, refusal('not-configured', NO_IDEAS_FOLDER))
const unknownSection = (response: ServerResponse, section: string, sections: string[]) =>
  sendJson(response, 400, refusal('unknown-section', `Unknown section "${section}": choose one of ${sections.join(', ')}.`))

const ideasFolder = (paths: IdeaLakePaths) => (paths.ideas ? isFolder(paths.ideas) : Promise.resolve(false))

async function readLake(source: string | undefined): Promise<IdeaLakeData> {
  // An ideas file (one Markdown note) gives posts their themes but is no ideas folder.
  if (!source || !(await stat(source)).isDirectory()) return { configured: false, reason: NO_IDEAS_FOLDER }
  const read = await readIdeasSource(source, { bodies: true })
  return { configured: true, stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })), sections: sectionsOf(read.ideas), ideas: read.ideas.map(card), problems: read.problems }
}
