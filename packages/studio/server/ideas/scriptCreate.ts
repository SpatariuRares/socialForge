/**
 * The creation of an idea's script note when the idea moves to Script
 * (`ScriptCreate` of `stageChange.ts`), beside the moves of `scriptMove.ts`:
 * the checks on the file system before anything is written, and the
 * vault writer's `create` operation the planned change applies.
 */
import { lstat, readFile, realpath } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { IdeaRefusal } from '../../shared/ideaLake'
import { IDEA_LAKE_PATHS, type IdeaLakePaths } from '../../shared/setup'
import type { Idea } from '../publishing/ideaNotes'
import { isFolder } from '../setup/detect'
import { scriptNote } from './scriptNote'
import type { ScriptCreate } from './stageChange'
import { linkRoot, type VaultOperation } from './vaultWriter'

export type ScriptCreateOperation = { ok: true; operation: VaultOperation; link: string } | { ok: false; status: number; refusal: IdeaRefusal }

const NOTHING_CHANGED = 'Nothing was changed.'

/**
 * The creation of the idea's script note (`create`), from its format's
 * template in its format's scripts folder, with the link the idea writes to
 * it: its path below the link root (the vault, or the ideas folder without
 * one), without `.md`. Refused, before anything is written, when the template
 * or the folder is not set or not there, the folder is outside the link root,
 * or a note of that name is already in it.
 */
export async function scriptCreateOperation(create: ScriptCreate, idea: Idea, path: string, paths: IdeaLakePaths, today: string): Promise<ScriptCreateOperation> {
  const label = (key: ScriptCreate['folder' | 'template']) => IDEA_LAKE_PATHS.find((info) => info.key === key)!.label
  const missing = (code: 'missing-template' | 'missing-folder', error: string): ScriptCreateOperation => ({ ok: false, status: 400, refusal: { code, error: `${error} ${NOTHING_CHANGED}` } })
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
  const link = below(file)
  if (await lstat(file).then(() => true, () => false)) {
    const name = create.name.replace(/\.md$/, '')
    return { ok: false, status: 409, refusal: { code: 'name-collision', error: `A note named "${name}" is already in ${below(real)}: nothing was changed.` } }
  }
  const ideaLink = below(join(await realpath(paths.ideas!), ...path.split('/')))
  const sources = Array.isArray(idea.fields.fonte) ? idea.fields.fonte : idea.fields.fonte?.trim() ? [idea.fields.fonte.trim()] : []
  const markdown = scriptNote(template, { title: create.title, idea: ideaLink, format: create.format, sources, today })
  return { ok: true, operation: { kind: 'create', file, markdown }, link }
}
