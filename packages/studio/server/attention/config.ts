import { basename, resolve } from 'node:path'
import type { DatedFolder } from '../sources/datedFolders'
import type { LinkFolder } from './links'

export interface AttentionConfig {
  /** The labels of the dated folders declared `published`. */
  publishedFolders: string[]
  /** The folders checked for broken links: every dated folder, then `STUDIO_RENDERS`. */
  linkFolders: LinkFolder[]
}

/** What the attention list checks, from the dated folders and `STUDIO_RENDERS`. */
export function attentionConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string, datedFolders: DatedFolder[]): AttentionConfig {
  const renders = env.STUDIO_RENDERS?.trim()
  return {
    publishedFolders: datedFolders.filter((folder) => folder.state === 'published').map((folder) => folder.label),
    linkFolders: [
      ...datedFolders.map(({ label, dir }) => ({ label, dir })),
      // Named by its own folder name: an absolute path would show the home folder.
      ...(renders ? [{ label: basename(resolve(cwd, renders)), dir: resolve(cwd, renders) }] : []),
    ],
  }
}
