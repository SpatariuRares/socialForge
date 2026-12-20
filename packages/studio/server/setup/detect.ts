/**
 * The folders of a project, found where ReelForge puts them
 * (`FOLDER_ROLES`). A folder the project does not have is left out; the
 * setup screen shows it as not found and lets the owner pick another.
 */
import { stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { FOLDER_ROLES, type ProjectDetection } from '../../shared/setup'

export const isFolder = async (path: string) => (await stat(path).catch(() => undefined))?.isDirectory() === true

export async function detectProject(path: string): Promise<ProjectDetection> {
  const project = resolve(path)
  if (!(await isFolder(project))) throw new Error(`Folder not found: ${project}`)
  const found: ProjectDetection = { project, folders: {} }
  for (const { role, usual } of FOLDER_ROLES) {
    const folder = join(project, ...usual.split('/'))
    if (await isFolder(folder)) found.folders[role] = folder
  }
  return found
}
