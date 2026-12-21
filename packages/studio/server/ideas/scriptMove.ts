/**
 * Where an idea's script note goes when the idea changes stage (`ScriptMove`
 * of `stageChange.ts`), named as the Spati vault names its scripts:
 *
 * - Copione: `<format> - Copione - X`, in the format's scripts folder;
 * - Da girare: `<format> - Copione da girare - <day> <month> - <NN> - X`, in
 *   the same folder, the day and the Italian month of the recording date
 *   (`22 dicembre`), `NN` the next number of that day's running order
 *   (`01`, `02`…, after the scripts of that day already there);
 * - Programmato: `<format> - Programmato - X`, in the format's scheduled folder;
 * - Pubblicato: `<format> - Pubblicato - X`, in the format's published folder.
 *
 * `<format>` is `Reel` or `Carosello`: the script note's `formato`, else the
 * start of its name, else the idea's `formato`. `X` is the script note's name
 * without the form it has now, so a name given by hand is kept. The note's
 * own `stato`, `registrazione` (Da girare) and `updated` change with it.
 *
 * The move is one operation of the vault writer's planned change, so every
 * wikilink to the script note, the idea's `copione` included, is rewritten,
 * all or nothing. A script note that is not there, a folder not set or not
 * there, or a note already at the new name refuses the change before
 * anything is written.
 */
import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { IdeaRefusal } from '../../shared/ideaLake'
import { SCRIPT_FORMATS, type ScriptFormat } from '../../shared/ideaStages'
import { IDEA_LAKE_PATHS, type IdeaLakePath, type IdeaLakePaths } from '../../shared/setup'
import type { Idea } from '../publishing/ideaNotes'
import { parseFrontmatter } from '../publishing/ideasFrontmatter'
import { editNote } from './noteEdit'
import type { ScriptMove } from './stageChange'
import { isNotePath, linkRoot, versionOf, type VaultOperation } from './vaultWriter'

export type ScriptMoveOperation = { ok: true; operation?: VaultOperation } | { ok: false; status: number; refusal: IdeaRefusal }

const NOTHING_CHANGED = 'Nothing was changed.'

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']

const FOLDERS: Record<ScriptFormat, Record<ScriptMove['stage'], IdeaLakePath>> = {
  Reel: { Copione: 'reelScripts', 'Da girare': 'reelScripts', Programmato: 'reelScheduled', Pubblicato: 'reelPublished' },
  Carosello: { Copione: 'carouselScripts', 'Da girare': 'carouselScripts', Programmato: 'carouselScheduled', Pubblicato: 'carouselPublished' },
}

/** The forms a script note's name has, before its title. */
const FORM = /^(Reel|Carosello) - (?:Copione da girare - \d{1,2} [a-z]+ - \d+ - |Copione da girare - |Copione in bozza - |Copione - |Programmato - |Pubblicato - )/

/** The target of the idea's `copione` wikilink, without alias, heading or `.md`; undefined without one. */
export function scriptLink(value: string | string[] | undefined): string | undefined {
  const text = (Array.isArray(value) ? value[0] : value)?.trim() ?? ''
  const inner = /^!?\[\[([^[\]]+)\]\]$/.exec(text)?.[1] ?? text
  const target = inner.split(/\\?\||#/)[0].trim().replace(/\.md$/i, '')
  return target === '' ? undefined : target
}

/** The operation that puts the script note `idea` links where `move` says; none when it is already there as it should be. */
export async function scriptMoveOperation(move: ScriptMove, idea: Idea, paths: IdeaLakePaths, today: string): Promise<ScriptMoveOperation> {
  const link = scriptLink(idea.fields.copione)!
  const { root } = await linkRoot(paths.ideas!, paths.vault)
  const missingScript: ScriptMoveOperation = {
    ok: false,
    status: 409,
    refusal: { code: 'missing-script', error: `The script note "${link}" that copione links is not in the vault: restore it or fix copione. ${NOTHING_CHANGED}` },
  }
  if (!isNotePath(`${link}.md`)) return missingScript
  const file = join(root, ...`${link}.md`.split('/'))
  const markdown = await readFile(file, 'utf8').catch(() => undefined)
  if (markdown === undefined) return missingScript

  const name = link.slice(link.lastIndexOf('/') + 1)
  const fields = parseFrontmatter(markdown)
  const format = formatOf(fields.formato) ?? formatOf(FORM.exec(name)?.[1]) ?? formatOf(idea.fields.formato)
  if (!format) return { ok: false, status: 400, refusal: { code: 'invalid', error: `Studio cannot tell the format of the script note "${link}": write Reel or Carosello in its formato. ${NOTHING_CHANGED}` } }
  const title = name.replace(FORM, '')

  const key = FOLDERS[format][move.stage]
  const folderName = `${IDEA_LAKE_PATHS.find((info) => info.key === key)!.label} folder`
  const missingFolder = (error: string): ScriptMoveOperation => ({ ok: false, status: 400, refusal: { code: 'missing-folder', error: `${error} ${NOTHING_CHANGED}` } })
  const folder = paths[key]
  if (!folder) return missingFolder(`No ${folderName}: set it in this profile's Settings.`)
  const real = await realpath(folder).catch(() => undefined)
  if (!real) return missingFolder(`The ${folderName} ${folder} is not there.`)
  if (!real.startsWith(root + sep)) return missingFolder(`The ${folderName} ${folder} is not inside the vault.`)

  const nextName = await nameAt(move, format, title, real, file)
  const to = join(real, `${nextName}.md`)
  const edited = editNote(markdown, {
    fields: [
      ['stato', move.stage],
      ...(move.recording ? [['registrazione', move.recording] as [string, string]] : []),
      ...(move.unrecorded ? [['registrazione', ''] as [string, string]] : []),
      ['updated', today],
    ],
  }) ?? markdown
  const version = versionOf(markdown)
  if (to === file) return edited === markdown ? { ok: true } : { ok: true, operation: { kind: 'write', file, markdown: edited, version } }
  if (await lstat(to).then(() => true, () => false)) {
    const below = relative(root, real).split(sep).join('/')
    return { ok: false, status: 409, refusal: { code: 'name-collision', error: `A note named "${nextName}" is already in ${below}: nothing was changed.` } }
  }
  return { ok: true, operation: { kind: 'move', from: file, to, version, markdown: edited } }
}

function formatOf(value: string | string[] | undefined): ScriptFormat | undefined {
  const text = (Array.isArray(value) ? value[0] : value)?.trim()
  return SCRIPT_FORMATS.find((format) => format.value === text)?.value
}

/** The script note's name at `move`'s place, without `.md`. */
async function nameAt(move: ScriptMove, format: ScriptFormat, title: string, folder: string, current: string): Promise<string> {
  if (move.stage === 'Copione') return `${format} - Copione - ${title}`
  if (move.stage === 'Programmato') return `${format} - Programmato - ${title}`
  if (move.stage === 'Pubblicato') return `${format} - Pubblicato - ${title}`
  const [, month, day] = move.recording!.split('-').map(Number)
  const date = `${day} ${MONTHS[month - 1]}`
  const prefix = `${format} - Copione da girare - ${date} - `
  const numbers = (await readdir(folder))
    .filter((entry) => join(folder, entry) !== current && entry.startsWith(prefix))
    .map((entry) => Number(/^(\d+) - /.exec(entry.slice(prefix.length))?.[1] ?? 0))
  const next = Math.max(0, ...numbers) + 1
  return `${prefix}${String(next).padStart(2, '0')} - ${title}`
}
