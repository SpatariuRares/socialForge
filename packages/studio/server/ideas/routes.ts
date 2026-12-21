/**
 * The routes of the Idea Lake area: the ideas of a profile, read from the
 * notes of its ideas folder (ADR 0001; the `ideas` path of the profile's
 * Idea Lake paths, `server/setup/ideaLake.ts`) through the shared reader
 * (`readIdeasSource`). Read only for now: nothing here writes the vault.
 */
import { stat } from 'node:fs/promises'
import { IDEA_STAGES } from '../../shared/ideaStages'
import type { IdeaCard, IdeaLakeData } from '../../shared/ideaLake'
import type { IdeaLakePaths } from '../../shared/setup'
import { sendJson, type AreaRoutes } from '../http'
import { readIdeasSource, type Idea } from '../publishing/ideaNotes'
import type { FrontmatterValue } from '../publishing/ideasFrontmatter'

export const NO_IDEAS_FOLDER =
  "No ideas folder: set Ideas, the folder of the idea notes in your vault, in this profile's Settings (STUDIO_IDEAS for a profile set up by environment variables)."

/** `GET /api/ideas`: the profile's ideas, from the `ideas` folder of its Idea Lake `paths`. */
export function ideaLakeRoutes(paths: IdeaLakePaths): AreaRoutes {
  return async (request, response, url) => {
    if (url.pathname !== '/api/ideas' || request.method !== 'GET') return false
    try {
      sendJson(response, 200, await readLake(paths.ideas))
    } catch (error) {
      sendJson(response, 500, { error: `The ideas source cannot be read: ${(error as Error).message}` })
    }
    return true
  }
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
