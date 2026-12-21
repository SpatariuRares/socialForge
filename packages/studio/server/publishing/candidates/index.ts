import { join } from 'node:path'
import { CANDIDATE_MATURITIES, candidateMaturity, type Candidate, type CalendarPost, type CalendarProblem } from '../../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { postFolder, undatedId } from '../checks'
import { POST_ID_PATTERN, type ProjectConfig } from '../project'
import { handoffSeries } from '../handoff'
import { readProjectFolders } from './folders'
import { findPreview, previewUrl } from '../preview'
import { readIdeaNoteLinks, readIdeas } from '../ideasFolder'
import { sameThemeNear, themesOfFolder } from '../signals/sameTheme'
import { readBriefs, readPlans } from './reelforge'

export { candidatesConfigFromEnv, type CandidatesConfig } from './config'

export interface CandidatesOptions extends ProjectConfig {
  /** Keep the editable pool accessible even when every day has a post. */
  includePool?: boolean
  /**
   * The ReelForge renders folder (`[folders] renders` of reelforge.toml),
   * where its Post briefs and Batch plans live. Optional.
   */
  rendersDir?: string
  /** The profile's API the preview URLs point to, `/api` by default. */
  apiBase?: string
  /**
   * The ideas source (`STUDIO_IDEAS`). A note of an ideas folder that links
   * several posts makes them versions of one idea. Optional.
   */
  ideas?: string
  /**
   * The same-theme settings (`STUDIO_IDEAS_IGNORE`, `STUDIO_SAME_THEME_DAYS`).
   * With them and `ideas`, each candidate carries its themes. Optional.
   */
  sameTheme?: { days: number; ignore?: string[] }
}

/**
 * Wrap a calendar source (already carrying signals) so every empty day lists
 * a shortlist of the undated posts that could fill it (`candidates`), and the
 * whole ranked list is served once (`candidatePool`).
 *
 * With ReelForge's planning files, Post briefs come first (ready ones, then
 * those in progress, then the blocked ones), then the posts of Batch plans
 * that have no brief yet, then the undated post folders that neither names.
 * Approved content ranks first whatever its source, and a ready brief before
 * the other briefs (see `candidateMaturity`). A brief or plan entry whose
 * folder exists borrows its folder and state; one whose post is dated or
 * published, or a brief that is done, is left out. A candidate already on the
 * calendar is left out too, and so is an older version of a post on it
 * (`<id>` before `<id>-v<N>`, or a post an ideas note links with it). A folder
 * without copy.json is reported in `problems`. Only reads files.
 */
export function withCandidates(source: CalendarSource, options: CandidatesOptions): CalendarSource {
  return async () => {
    const data = await source()
    const emptyDays = data.signals?.emptyDays ?? []
    const listed = await listCandidates(options)
    const problems = listed.problems.length > 0 ? { problems: [...(data.problems ?? []), ...listed.problems] } : {}
    if (emptyDays.length === 0 && !options.includePool) return { ...data, ...problems, candidates: [] }

    const unplaced = withoutScheduled(listed.candidates, data.posts, await readIdeaVersions(options.ideas))
    const pool = await withThemes(unplaced, options)
    const days = emptyDays.map(({ date }, index) => ({ date, candidates: shortlist(forDay(pool, date, data.posts, options.sameTheme?.days), index) }))
    return { ...data, ...problems, candidates: days, candidatePool: pool }
  }
}

async function listCandidates(options: CandidatesOptions): Promise<{ candidates: Candidate[]; problems: CalendarProblem[] }> {
  const folders = await readProjectFolders(options)
  const briefs = options.rendersDir ? await readBriefs(options.rendersDir) : []
  const plans = options.rendersDir ? await readPlans(options.rendersDir) : []

  const undated = new Map(folders.undated.map((candidate) => [candidate.id, candidate]))
  /** A brief or plan entry is out when its post exists but is not an undated candidate. */
  const datedOrPublished = (id: string) => folders.allIds.has(id) && !undated.has(id)
  const named = new Set<string>()
  const ranked: { rank: number; candidate: Candidate }[] = []

  const doneBriefs = new Set(briefs.filter((brief) => brief.status === 'done').map((brief) => brief.id))
  for (const brief of briefs) {
    if (brief.kind !== 'post') continue
    named.add(brief.id)
    if (brief.status === 'done' || datedOrPublished(brief.id)) continue
    const folder = undated.get(brief.id)
    const blockedBy = brief.blockedBy.filter((id) => !doneBriefs.has(id))
    const candidate: Candidate = {
      id: brief.id,
      name: folder?.name ?? brief.angle ?? brief.id,
      origin: 'brief',
      ...(folder?.series && { series: folder.series }),
      ...(folder && { cf: folder.cf, state: folder.state }),
      ...((brief.formats ?? folder?.formats) && { formats: brief.formats ?? folder?.formats }),
      ...((brief.hook ?? folder?.hook) && { hook: brief.hook ?? folder?.hook }),
      briefStatus: brief.status,
      blockedBy,
      ...(brief.plan && { plan: brief.plan }),
    }
    ranked.push({ rank: blockedBy.length > 0 ? 2 : brief.status === 'ready' ? 0 : 1, candidate })
  }

  for (const post of plans) {
    if (named.has(post.id)) continue
    named.add(post.id)
    if (datedOrPublished(post.id)) continue
    const folder = undated.get(post.id)
    const formats = post.formats ?? folder?.formats
    ranked.push({
      rank: 3,
      candidate: {
        id: post.id,
        name: folder?.name ?? post.angle ?? post.id,
        origin: 'plan',
        ...(folder?.series && { series: folder.series }),
        ...(folder && { cf: folder.cf, state: folder.state }),
        ...(formats && { formats }),
        ...((post.hook ?? folder?.hook) && { hook: post.hook ?? folder?.hook }),
        plan: post.plan,
      },
    })
  }

  for (const candidate of folders.undated) {
    if (!named.has(candidate.id)) ranked.push({ rank: candidate.state === 'approved' ? 4 : 5, candidate })
  }

  // Maturity first (a ready brief that is blocked waits with the other briefs), then the source order.
  const tier = ({ rank, candidate }: { rank: number; candidate: Candidate }) => {
    const maturity = CANDIDATE_MATURITIES.indexOf(candidateMaturity(candidate))
    return maturity === 1 && rank === 2 ? 2 : maturity
  }
  ranked.sort((a, b) => tier(a) - tier(b) || a.rank - b.rank || a.candidate.id.localeCompare(b.candidate.id))
  const candidates = ranked.map(({ candidate }) => candidate)
  if (options.rendersDir) {
    for (const candidate of candidates) {
      if (!candidate.series && POST_ID_PATTERN.test(candidate.id)) {
        const series = await handoffSeries(join(options.rendersDir, candidate.id))
        if (series) candidate.series = series
      }
      if (await findPreview(options.rendersDir, candidate.id)) candidate.preview = previewUrl(candidate.id, options.apiBase)
    }
  }
  return { candidates, problems: folders.problems }
}

/**
 * The ranked pool as one empty day sees it: a candidate that shares a theme
 * with a post on the calendar near that day (`sameThemeNear`) carries those
 * posts in `sameTheme` and moves below the candidates of the same maturity
 * that do not. It is never left out.
 */
function forDay(pool: Candidate[], date: string, posts: CalendarPost[], days: number | undefined): Candidate[] {
  if (days === undefined) return pool
  const marked = pool.map((candidate) => {
    const sameTheme = candidate.themes ? sameThemeNear(candidate.themes, date, posts, days) : []
    return sameTheme.length > 0 ? { ...candidate, sameTheme } : candidate
  })
  // The pool is ranked: each run of one maturity keeps its order, the marked candidates last.
  const runs: Candidate[][] = []
  for (const candidate of marked) {
    const run = runs.at(-1)
    if (run && candidateMaturity(run[0]) === candidateMaturity(candidate)) run.push(candidate)
    else runs.push([candidate])
  }
  return runs.flatMap((run) => [...run.filter((candidate) => !candidate.sameTheme), ...run.filter((candidate) => candidate.sameTheme)])
}

/** How many candidates each empty day suggests. */
export const SHORTLIST_SIZE = 3

/**
 * The shortlist of the empty day at `index`: the ranked pool is dealt to the
 * empty days in date order, SHORTLIST_SIZE each, starting again from the top
 * when it runs out, so the best candidates go to the nearest days and the
 * days do not all repeat the same ones.
 */
function shortlist(pool: Candidate[], index: number): Candidate[] {
  if (pool.length <= SHORTLIST_SIZE) return pool
  return Array.from({ length: SHORTLIST_SIZE }, (_, offset) => pool[(index * SHORTLIST_SIZE + offset) % pool.length])
}

function withoutScheduled(candidates: Candidate[], posts: CalendarPost[], ideaNotes: string[][]): Candidate[] {
  // A post merged from several sources keeps the folders of the others in `alsoIn`.
  const placed = posts.flatMap((post) => [post.cf, ...(post.alsoIn ?? []).map((entry) => entry.cf)])
  const cfs = new Set(placed)
  // Folders match when equal, or when one is `YYYY-MM-DD-<id>` and the other `<id>`.
  const ids = new Set(placed.map(postFolder).flatMap((folder) => [folder, undatedId(folder) ?? folder]))
  // The newest version of each post on the calendar: `<id>` is version 1 of `<id>-v<N>`.
  const newest = new Map<string, number>()
  for (const id of ids) {
    const { base, version } = postVersion(id)
    newest.set(base, Math.max(newest.get(base) ?? 0, version))
  }
  const superseded = (id: string) => {
    const { base, version } = postVersion(id)
    return (newest.get(base) ?? 0) > version
  }
  const linkedToPlaced = (id: string) => ideaNotes.some((note) => note.includes(id) && note.some((other) => other !== id && ids.has(other)))
  return candidates.filter(
    (candidate) =>
      !(candidate.cf && cfs.has(candidate.cf)) && !ids.has(candidate.id) && !superseded(candidate.id) && !linkedToPlaced(candidate.id),
  )
}

/** `<id>-v<N>` is version N of `<id>`; any other id is version 1 of itself. */
function postVersion(id: string): { base: string; version: number } {
  const match = /^(.+)-v(\d+)$/.exec(id)
  return match ? { base: match[1], version: Number(match[2]) } : { base: id, version: 1 }
}

/** The candidates with the themes the ideas source gives them; as they are when it cannot be read (with a warning). */
async function withThemes(candidates: Candidate[], options: CandidatesOptions): Promise<Candidate[]> {
  if (!options.ideas || !options.sameTheme) return candidates
  let ideas: Map<string, string[]>
  try {
    ideas = await readIdeas(options.ideas, { ignore: options.sameTheme.ignore })
  } catch (error) {
    console.warn(`Studio: cannot read the ideas source ${options.ideas}: ${(error as Error).message}`)
    return candidates
  }
  return candidates.map((candidate) => {
    const themes = themesOfFolder(candidate.id, ideas)
    return themes.length > 0 ? { ...candidate, themes } : candidate
  })
}

/** The posts each ideas note links together; none when the source cannot be read (with a warning). */
async function readIdeaVersions(ideas: string | undefined): Promise<string[][]> {
  if (!ideas) return []
  try {
    return await readIdeaNoteLinks(ideas)
  } catch (error) {
    console.warn(`Studio: cannot read the ideas source ${ideas}: ${(error as Error).message}`)
    return []
  }
}
