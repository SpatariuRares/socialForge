/**
 * The routes of the Idea Lake area: the ideas of a profile, read from the
 * notes of its ideas folder (ADR 0001; the `ideas` path of the profile's
 * Idea Lake paths, `server/setup/ideaLake.ts`) through the shared reader
 * (`readIdeasSource`). One idea is read and saved through the vault writer
 * (`vaultWriter.ts`), the one place that writes the notes.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { lstat, readFile, realpath, stat } from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'
import { IDEA_STAGES } from '../../shared/ideaStages'
import type { IdeaCapture, IdeaCard, IdeaDetails, IdeaFields, IdeaLakeData, IdeaLinksUpdate, IdeaRefusal, IdeaStageChange, IdeaUpdate, PostChoice } from '../../shared/ideaLake'
import { IDEA_LAKE_PATHS, type IdeaLakePaths } from '../../shared/setup'
import { todayIn } from '../../shared/timeZone'
import { localWriteRefusal, readJsonBody, sendJson, type AreaRoutes } from '../http'
import { readIdea, readIdeasSource, type Idea } from '../publishing/ideaNotes'
import type { FrontmatterValue } from '../publishing/ideasFrontmatter'
import { captureRequest, captureNote } from './capture'
import { editNote } from './noteEdit'
import { linkedPosts, POSTS_FIELD } from './postLinks'
import { scriptNote } from './scriptNote'
import { scriptLink, scriptMoveOperation } from './scriptMove'
import { planStageChange, sectionMove, type ScriptCreate, type StageAnswers } from './stageChange'
import { CHANGED_OUTSIDE_STUDIO, createVaultWriter, linkRoot, type VaultNote, type VaultOperation, type VaultWriter } from './vaultWriter'

export const NO_IDEAS_FOLDER =
  "No ideas folder: set Ideas, the folder of the idea notes in your vault, in this profile's Settings (STUDIO_IDEAS for a profile set up by environment variables)."

/** The largest save Studio takes: a note's body and fields. */
const MAX_BODY = 2 * 1024 * 1024

/** The idea fields Studio edits, and the frontmatter key each one writes. */
const FIELD_KEYS: Record<Exclude<keyof IdeaFields, 'section'>, string> = { format: 'formato_proposto', source: 'fonte', priority: 'priorità', hook: 'gancio' }

export interface IdeaLakeRouteOptions {
  /** The profile's today (its Publishing `today`): a save sets `updated` to it. This machine's date without one. */
  today?: () => string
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
export function ideaLakeRoutes(paths: IdeaLakePaths, options: IdeaLakeRouteOptions = {}): AreaRoutes {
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
      if (!writer || !(await isFolder(paths.ideas))) refuse(response, 404, { code: 'not-configured', error: NO_IDEAS_FOLDER })
      else await captureIdea(request, response, { writer, paths, today: options.today ?? (() => todayIn(undefined)) })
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
    if (!writer || !(await isFolder(paths.ideas))) {
      refuse(response, 404, { code: 'not-configured', error: NO_IDEAS_FOLDER })
      return true
    }
    const context = { writer, paths, today: options.today ?? (() => todayIn(undefined)) }
    if (stage) await changeStage(request, response, context)
    else if (links) await saveLinks(request, response, context, options.postChoices)
    else if (request.method === 'GET') await readDetails(response, url.searchParams.get('path') ?? '', context)
    else await saveDetails(request, response, context)
    return true
  }
}

interface NoteContext {
  writer: VaultWriter
  paths: IdeaLakePaths
  today: () => string
}

async function readDetails(response: ServerResponse, path: string, { writer, paths }: NoteContext): Promise<void> {
  const note = await writer.read(path)
  const idea = note && readIdea(path, note.markdown)
  if (!note || !idea) return refuse(response, 404, { code: 'not-found', error: `No idea note at ${path}` })
  sendJson(response, 200, details(idea, note, paths))
}

async function saveDetails(request: IncomingMessage, response: ServerResponse, { writer, paths, today }: NoteContext): Promise<void> {
  const refused = localWriteRefusal(request, 'The Idea Lake')
  if (refused) return sendJson(response, 403, { error: refused })
  if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) return sendJson(response, 415, { error: 'Send application/json' })
  const update = ideaUpdate(await readJsonBody(request, MAX_BODY))
  if (typeof update === 'string') return refuse(response, 400, { code: 'invalid', error: update })

  const note = await writer.read(update.path)
  if (!note || !readIdea(update.path, note.markdown)) return refuse(response, 404, { code: 'not-found', error: `No idea note at ${update.path}` })
  const fields = (Object.keys(FIELD_KEYS) as (keyof typeof FIELD_KEYS)[]).flatMap((field): [string, string][] =>
    update.fields?.[field] === undefined ? [] : [[FIELD_KEYS[field], update.fields[field]!]],
  )
  const markdown = editNote(note.markdown, { fields: [...fields, ['updated', today()]], ...(update.body !== undefined && { body: update.body }) })
  if (markdown === undefined) return refuse(response, 404, { code: 'not-found', error: `No idea note at ${update.path}` })

  let to: string | undefined
  if (update.fields?.section !== undefined) {
    const { ideas } = await readIdeasSource(paths.ideas!)
    const sections = sectionsOf(ideas)
    const section = update.fields.section
    if (!sections.includes(section)) return refuse(response, 400, { code: 'unknown-section', error: `Unknown section "${section}": choose one of ${sections.join(', ')}.` })
    to = sectionMove(update.path, section)
    const title = readIdea(update.path, note.markdown)!.title
    const twin = to && ideas.some((idea) => idea.section === section && idea.path !== update.path && idea.title.localeCompare(title, undefined, { sensitivity: 'accent' }) === 0)
    if (twin) return refuse(response, 409, { code: 'name-collision', error: `An idea named "${title}" is already in ${section}: nothing was changed.` })
  }

  const saved = await saveNote({ writer, paths, today }, update.path, markdown, update.version, to)
  if (!saved.ok) return refuse(response, saved.status, saved.refusal)
  sendJson(response, 200, details(readIdea(saved.note.path, saved.note.markdown)!, saved.note, paths))
}

type Saved = { ok: true; note: VaultNote } | { ok: false; status: number; refusal: IdeaRefusal }

/**
 * Writes `markdown` to the idea note at `path`, still at `version`; with `to`,
 * moves it there (below the ideas folder). With `to` or other operations
 * (`also`, applied before the idea's own: a script note to create), through
 * the vault writer's planned change, which rewrites every wikilink to a moved
 * note and changes nothing when any check fails.
 */
async function saveNote({ writer, paths }: NoteContext, path: string, markdown: string, version: string, to?: string, also: VaultOperation[] = []): Promise<Saved> {
  if (to === undefined && also.length === 0) {
    const written = await writer.write(path, markdown, version)
    if (written.ok) return written
    return { ok: false, status: written.code === 'changed-outside-studio' ? 409 : 404, refusal: { code: written.code, error: written.error } }
  }
  const file = (note: string) => join(paths.ideas!, ...note.split('/'))
  const own: VaultOperation = to === undefined ? { kind: 'write', file: file(path), markdown, version } : { kind: 'move', from: file(path), to: file(to), version, markdown }
  const changed = await writer.change([...also, own], { vault: paths.vault })
  const saved = changed.ok && changed.notes[changed.notes.length - 1]
  if (saved) return { ok: true, note: { path: to ?? path, markdown: saved.markdown, version: saved.version } }
  if (changed.ok) throw new Error('A planned change wrote no note')
  const STATUS = { 'changed-outside-studio': 409, 'name-collision': 409, 'not-found': 404, 'not-writable': 500, failed: 500 } as const
  const slash = to?.lastIndexOf('/') ?? -1
  const error =
    changed.code === 'name-collision' && to !== undefined
      ? `A note named "${to.slice(slash + 1).replace(/\.md$/, '')}" is already in ${slash < 0 ? 'the ideas folder' : to.slice(0, slash)}: nothing was changed.`
      : changed.error
  return { ok: false, status: STATUS[changed.code], refusal: { code: changed.code, error } }
}

async function changeStage(request: IncomingMessage, response: ServerResponse, { writer, paths, today }: NoteContext): Promise<void> {
  const refused = localWriteRefusal(request, 'The Idea Lake')
  if (refused) return sendJson(response, 403, { error: refused })
  if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) return sendJson(response, 415, { error: 'Send application/json' })
  const change = stageChange(await readJsonBody(request, MAX_BODY))
  if (typeof change === 'string') return refuse(response, 400, { code: 'invalid', error: change })

  const note = await writer.read(change.path)
  const idea = note && readIdea(change.path, note.markdown)
  if (!note || !idea) return refuse(response, 404, { code: 'not-found', error: `No idea note at ${change.path}` })
  if (note.version !== change.version) return refuse(response, 409, { code: 'changed-outside-studio', error: CHANGED_OUTSIDE_STUDIO })
  const plan = planStageChange(idea.stage, change.stage, change.answers, change.path, { scripted: scriptLink(idea.fields.copione) !== undefined })
  if (!plan.ok) return refuse(response, 400, { code: 'invalid', error: plan.error })
  const script = plan.create && (await scriptOperation(plan.create, idea, change.path, paths, today()))
  if (script && !script.ok) return refuse(response, script.status, script.refusal)
  // The script note the idea already links follows it; its links, the idea's `copione` included, are rewritten by the planned change.
  const moved = plan.script && (await scriptMoveOperation(plan.script, idea, paths, today()))
  if (moved && !moved.ok) return refuse(response, moved.status, moved.refusal)
  const fields: [string, string][] = [...plan.fields, ...(script ? [[plan.create!.link, `[[${script.link}]]`] as [string, string]] : []), ['updated', today()]]
  const markdown = editNote(note.markdown, { fields })
  if (markdown === undefined) return refuse(response, 404, { code: 'not-found', error: `No idea note at ${change.path}` })

  const also = [...(script ? [script.operation] : []), ...(moved && moved.operation ? [moved.operation] : [])]
  const saved = await saveNote({ writer, paths, today }, change.path, markdown, change.version, plan.move, also)
  if (!saved.ok) return refuse(response, saved.status, saved.refusal)
  sendJson(response, 200, details(readIdea(saved.note.path, saved.note.markdown)!, saved.note, paths))
}

type ScriptOperation = { ok: true; operation: VaultOperation; link: string } | { ok: false; status: number; refusal: IdeaRefusal }

const NOTHING_CHANGED = 'Nothing was changed.'

/**
 * The creation of the idea's script note (`create`), from its format's
 * template in its format's scripts folder, with the link the idea writes to
 * it: its path below the link root (the vault, or the ideas folder without
 * one), without `.md`. Refused, before anything is written, when the template
 * or the folder is not set or not there, the folder is outside the link root,
 * or a note of that name is already in it.
 */
async function scriptOperation(create: ScriptCreate, idea: Idea, path: string, paths: IdeaLakePaths, today: string): Promise<ScriptOperation> {
  const label = (key: ScriptCreate['folder' | 'template']) => IDEA_LAKE_PATHS.find((info) => info.key === key)!.label
  const missing = (code: 'missing-template' | 'missing-folder', error: string): ScriptOperation => ({ ok: false, status: 400, refusal: { code, error: `${error} ${NOTHING_CHANGED}` } })
  const folderName = `${label(create.folder)} folder`
  const folder = paths[create.folder]
  if (!folder) return missing('missing-folder', `No ${folderName}: set it in this profile's Settings.`)
  if (!(await isFolder(folder))) return missing('missing-folder', `The ${folderName} ${folder} is not there.`)
  const templatePath = paths[create.template]
  if (!templatePath) return missing('missing-template', `No ${label(create.template)}: set it in this profile's Settings.`)
  const template = await readFile(templatePath, 'utf8').catch(() => undefined)
  if (template === undefined) return missing('missing-template', `The ${label(create.template)} ${templatePath} is not there.`)

  const { root } = await linkRoot(paths.ideas!, paths.vault)
  const real = await realpath(folder)
  if (!real.startsWith(root + sep)) return missing('missing-folder', `The ${folderName} ${folder} is not inside the vault.`)
  const below = (file: string) => relative(root, file).split(sep).join('/').replace(/\.md$/, '')
  const file = join(real, create.name)
  const scriptLink = below(file)
  if (await lstat(file).then(() => true, () => false)) {
    const name = create.name.replace(/\.md$/, '')
    return { ok: false, status: 409, refusal: { code: 'name-collision', error: `A note named "${name}" is already in ${below(real)}: nothing was changed.` } }
  }
  const ideaLink = below(join(await realpath(paths.ideas!), ...path.split('/')))
  const sources = Array.isArray(idea.fields.fonte) ? idea.fields.fonte : idea.fields.fonte?.trim() ? [idea.fields.fonte.trim()] : []
  const markdown = scriptNote(template, { title: create.title, idea: ideaLink, format: create.format, sources, today })
  return { ok: true, operation: { kind: 'create', file, markdown }, link: scriptLink }
}

/** The stage change a request sends, or why it cannot be read. */
function stageChange(body: Record<string, unknown> | undefined): IdeaStageChange | string {
  if (!body) return 'The body is not a JSON object'
  const { path, version, stage, answers } = body
  if (typeof path !== 'string' || typeof version !== 'string') return 'Send the path and the version of the note'
  if (typeof stage !== 'string') return 'Send the stage to move the idea to'
  if (answers !== undefined && (typeof answers !== 'object' || answers === null || Array.isArray(answers))) return 'The answers must be an object'
  const given = (answers ?? {}) as Record<string, unknown>
  for (const [key, value] of Object.entries(given)) if (typeof value !== 'string') return `The answer "${key}" must be text`
  return { path, version, stage, answers: given as StageAnswers }
}

/** Writes the posts an idea links to its `reelforge`, through the vault writer, as a save does. */
async function saveLinks(
  request: IncomingMessage,
  response: ServerResponse,
  { writer, paths, today }: NoteContext,
  choices: (() => Promise<PostChoice[]>) | undefined,
): Promise<void> {
  const refused = localWriteRefusal(request, 'The Idea Lake')
  if (refused) return sendJson(response, 403, { error: refused })
  if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) return sendJson(response, 415, { error: 'Send application/json' })
  const update = linksUpdate(await readJsonBody(request, MAX_BODY))
  if (typeof update === 'string') return refuse(response, 400, { code: 'invalid', error: update })

  const note = await writer.read(update.path)
  const idea = note && readIdea(update.path, note.markdown)
  if (!note || !idea) return refuse(response, 404, { code: 'not-found', error: `No idea note at ${update.path}` })
  // A post already linked stays linkable even when it is gone; a new one must be a post of the profile.
  const linked = new Set(linkedPosts(idea.fields[POSTS_FIELD]))
  const added = update.posts.filter((id) => !linked.has(id))
  if (added.length > 0) {
    const known = new Set(((await choices?.()) ?? []).map((choice) => choice.id))
    const unknown = added.filter((id) => !known.has(id))
    if (unknown.length > 0) return refuse(response, 400, { code: 'invalid', error: `No post folder or candidate ${unknown.map((id) => `"${id}"`).join(', ')}` })
  }
  const markdown = editNote(note.markdown, { fields: [[POSTS_FIELD, update.posts], ['updated', today()]] })
  if (markdown === undefined) return refuse(response, 404, { code: 'not-found', error: `No idea note at ${update.path}` })

  const written = await writer.write(update.path, markdown, update.version)
  if (!written.ok) return refuse(response, written.code === 'changed-outside-studio' ? 409 : 404, { code: written.code, error: written.error })
  sendJson(response, 200, details(readIdea(update.path, markdown)!, written.note, paths))
}

/** The links a save sends, or why they cannot be read. */
function linksUpdate(body: Record<string, unknown> | undefined): IdeaLinksUpdate | string {
  if (!body) return 'The body is not a JSON object'
  const { path, version, posts } = body
  if (typeof path !== 'string' || typeof version !== 'string') return 'Send the path and the version of the note'
  if (!Array.isArray(posts) || posts.some((id) => typeof id !== 'string' || id.trim() === '')) return 'The posts must be a list of post ids'
  return { path, version, posts: [...new Set(posts.map((id: string) => id.trim()))] }
}

async function captureIdea(request: IncomingMessage, response: ServerResponse, { writer, paths, today }: NoteContext): Promise<void> {
  const refused = localWriteRefusal(request, 'The Idea Lake')
  if (refused) return sendJson(response, 403, { error: refused })
  if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) return sendJson(response, 415, { error: 'Send application/json' })
  const capture = captureRequest(await readJsonBody(request, MAX_BODY))
  if (typeof capture === 'string') return refuse(response, 400, { code: 'invalid', error: capture })

  const source = await readIdeasSource(paths.ideas!)
  const sections = sectionsOf(source.ideas)
  if (!sections.includes(capture.section)) {
    return refuse(response, 400, { code: 'unknown-section', error: `Unknown section "${capture.section}": choose one of ${sections.join(', ')}.` })
  }
  const collision = { code: 'name-collision' as const, error: `An idea named "${capture.title}" already exists in ${capture.section}: nothing was written.` }
  const same = (title: string) => title.localeCompare(capture.title, undefined, { sensitivity: 'accent' }) === 0
  if (source.ideas.some((idea) => idea.section === capture.section && same(idea.title))) return refuse(response, 409, collision)

  const { path, markdown } = captureNote(capture, today())
  const written = await writer.create(path, markdown)
  if (!written.ok) return written.code === 'exists' ? refuse(response, 409, collision) : refuse(response, 404, { code: 'not-found', error: written.error })
  sendJson(response, 201, details(readIdea(path, markdown)!, written.note, paths))
}

/** The sections that hold at least one idea, in name order: the board's sections, as `readLake` gives them. */
function sectionsOf(ideas: Idea[]): string[] {
  return [...new Set(ideas.flatMap((idea) => (idea.section ? [idea.section] : [])))].sort((a, b) => a.localeCompare(b))
}

/** The update a save sends, or why it cannot be read. */
function ideaUpdate(body: Record<string, unknown> | undefined): IdeaUpdate | string {
  if (!body) return 'The body is not a JSON object'
  const { path, version, fields, body: markdown } = body
  if (typeof path !== 'string' || typeof version !== 'string') return 'Send the path and the version of the note'
  if (markdown !== undefined && typeof markdown !== 'string') return 'The body must be text'
  if (fields !== undefined && (typeof fields !== 'object' || fields === null || Array.isArray(fields))) return 'The fields must be an object'
  const given = (fields ?? {}) as Record<string, unknown>
  for (const [key, value] of Object.entries(given)) {
    if (!(key in FIELD_KEYS) && key !== 'section') return `Unknown field "${key}"`
    if (typeof value !== 'string') return `The field "${key}" must be text`
  }
  if (given.priority !== undefined && given.priority !== 'subito' && given.priority !== '') return 'The priority is "subito" or empty'
  return { path, version, fields: given as IdeaFields, ...(markdown !== undefined && { body: markdown }) }
}

function details(idea: Idea, note: VaultNote, paths: IdeaLakePaths): IdeaDetails {
  const obsidian = obsidianLink(paths, idea.path)
  const posts = linkedPosts(idea.fields[POSTS_FIELD])
  return {
    path: idea.path,
    title: idea.title,
    ...(idea.section && { section: idea.section }),
    stage: idea.stage,
    format: joined(idea.fields.formato_proposto),
    source: joined(idea.fields.fonte),
    priority: text(idea.fields['priorità'])?.toLowerCase() === 'subito' ? 'subito' : '',
    hook: joined(idea.fields.gancio),
    body: idea.body ?? '',
    version: note.version,
    ...(obsidian && { obsidian }),
    ...(posts.length > 0 && { posts }),
  }
}

/** `obsidian://open` on the note, when the vault root holds the ideas folder; the vault is named after its folder. */
function obsidianLink({ vault, ideas }: IdeaLakePaths, path: string): string | undefined {
  if (!vault || !ideas) return undefined
  const file = relative(vault, join(ideas, ...path.split('/')))
  if (file === '' || file.startsWith('..') || file.startsWith(sep)) return undefined
  const name = file.split(sep).join('/').replace(/\.md$/, '')
  return `obsidian://open?vault=${encodeURIComponent(basename(vault))}&file=${encodeURIComponent(name)}`
}

function refuse(response: ServerResponse, status: number, refusal: IdeaRefusal): void {
  sendJson(response, status, refusal)
}

async function isFolder(path: string | undefined): Promise<boolean> {
  if (!path) return false
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/** A field's text, a list joined by commas; empty when absent. */
function joined(value: FrontmatterValue | undefined): string {
  return Array.isArray(value) ? value.join(', ') : (value?.trim() ?? '')
}

async function readLake(source: string | undefined): Promise<IdeaLakeData> {
  // An ideas file (one Markdown note) gives posts their themes but is no ideas folder.
  if (!source || !(await stat(source)).isDirectory()) return { configured: false, reason: NO_IDEAS_FOLDER }
  const read = await readIdeasSource(source, { bodies: true })
  const ideas = read.ideas.map(card)
  const sections = [...new Set(ideas.flatMap((idea) => (idea.section ? [idea.section] : [])))].sort((a, b) => a.localeCompare(b))
  return { configured: true, stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })), sections, ideas, problems: read.problems }
}

function card(idea: Idea): IdeaCard {
  const format = text(idea.fields.formato_proposto)
  const hook = text(idea.fields.gancio) ?? boldLead(idea.body ?? '')
  const resumeIf = text(idea.fields.riprendere_se)
  const reason = text(idea.fields.motivo)
  const posts = linkedPosts(idea.fields[POSTS_FIELD])
  return {
    path: idea.path,
    title: idea.title,
    ...(idea.section && { section: idea.section }),
    stage: idea.stage,
    ...(format && { format }),
    ...(text(idea.fields['priorità'])?.toLowerCase() === 'subito' && { priority: 'subito' as const }),
    ...(hook && { hook }),
    ...(resumeIf && { resumeIf }),
    ...(reason && { reason }),
    ...(posts.length > 0 && { posts }),
  }
}

/** A field's text, trimmed; none for a list or an empty value. */
function text(value: FrontmatterValue | undefined): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/**
 * The hook a note writes below its title, as the vault's ideas do: the first
 * paragraph after the `# ` heading, when it is all bold (`**…**`), before any
 * other heading.
 */
function boldLead(body: string): string | undefined {
  const lines = body.split(/\r?\n/)
  const title = lines.findIndex((line) => /^#\s/.test(line))
  const first = lines.slice(title + 1).find((line) => line.trim() !== '')
  if (first === undefined || /^#/.test(first)) return undefined
  const bold = /^\*\*(.+)\*\*$/.exec(first.trim())
  return bold ? bold[1].trim() : undefined
}
