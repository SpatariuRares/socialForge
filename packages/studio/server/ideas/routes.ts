/**
 * The routes of the Idea Lake area: the ideas of a profile, read from the
 * notes of its ideas source (ADR 0001) through the shared reader
 * (`readIdeasSource`). Read only for now: nothing here writes the vault.
 */
import { stat } from 'node:fs/promises'
import { IDEA_STAGES } from '../../shared/ideaStages'
import type { IdeaCard, IdeaLakeData } from '../../shared/ideaLake'
import { sendJson, type AreaRoutes } from '../http'
import { readIdeasSource, type Idea } from '../publishing/ideaNotes'
import type { FrontmatterValue } from '../publishing/ideasFrontmatter'

export interface IdeaLakeOptions {
  /** The ideas source: the folder of the profile's idea notes (`STUDIO_IDEAS`). Without it the area says what to set. */
  source?: string
}

const NOT_SET = 'No ideas source: set STUDIO_IDEAS to the folder of the idea notes in your vault, then restart Studio.'

export function ideaLakeRoutes(options: IdeaLakeOptions): AreaRoutes {
  return async (request, response, url) => {
    if (url.pathname !== '/api/ideas' || request.method !== 'GET') return false
    try {
      sendJson(response, 200, await readLake(options.source))
    } catch (error) {
      sendJson(response, 500, { error: `The ideas source cannot be read: ${(error as Error).message}` })
    }
    return true
  }
}

async function readLake(source: string | undefined): Promise<IdeaLakeData> {
  if (!source) return { configured: false, setting: 'STUDIO_IDEAS', reason: NOT_SET }
  if (!(await stat(source)).isDirectory()) {
    return {
      configured: false,
      setting: 'STUDIO_IDEAS',
      reason: `The ideas source ${source} is a file: the Idea Lake reads a folder of idea notes. Set STUDIO_IDEAS to that folder, then restart Studio.`,
    }
  }
  const read = await readIdeasSource(source, { bodies: true })
  const ideas = read.ideas.map(card)
  const sections = [...new Set(ideas.flatMap((idea) => (idea.section ? [idea.section] : [])))].sort((a, b) => a.localeCompare(b))
  return { configured: true, stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })), sections, ideas, problems: read.problems }
}

function card(idea: Idea): IdeaCard {
  const format = text(idea.fields.formato_proposto)
  const hook = text(idea.fields.gancio) ?? boldLead(idea.body ?? '')
  return {
    path: idea.path,
    title: idea.title,
    ...(idea.section && { section: idea.section }),
    stage: idea.stage,
    ...(format && { format }),
    ...(text(idea.fields['priorità'])?.toLowerCase() === 'subito' && { priority: 'subito' as const }),
    ...(hook && { hook }),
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
