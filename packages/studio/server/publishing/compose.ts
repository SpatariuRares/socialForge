/**
 * The Publishing area of one profile, built from its `STUDIO_*` settings:
 * its calendar sources, its scheduler, its planning and its media reader. Everything is built
 * per call, so two profiles share no source, store, mutex or cache.
 */
import { existsSync } from 'node:fs'
import type { CalendarPost } from '../../shared/calendar'
import { todayIn } from '../../shared/timeZone'
import { planningConfigFromEnv } from './planning/config'
import { emptyCalendar, mergeCalendars, type CalendarSource } from './calendar'
import { datedFoldersFromEnv, instagramConfigFromEnv, projectConfigFromEnv, queueConfigFromEnv, sameThemeConfigFromEnv } from './config'
import { readProjectCalendar } from './project'
import { readDatedFolders } from './sources/datedFolders'
import { instagramMedia, MEDIA_CACHE_MS, withInstagram, type Fetch } from './sources/instagram'
import { bucketToken } from './sources/instagramToken'
import { r2QueueSource, readQueueCalendar } from './sources/queue'
import { signalsConfigFromEnv, withSignals } from './signals'
import { withSameThemeSignal } from './signals/sameTheme'
import { candidatesConfigFromEnv, withCandidates } from './candidates'
import { readCaption, withPostDetails } from './details'
import { findPreview } from './preview'
import { createMediaReader } from './postMedia'
import { withAttention, withReadiness, withRenderCheck, withSlideLimit } from './attention'
import { attentionConfigFromEnv } from './attention/config'
import { createScheduler } from './scheduling'
import { schedulingConfigFromEnv } from './scheduling/config'
import { queueStoreFromConfig } from './scheduling/chooseStore'
import { r2ConfigFromEnv, type R2StoreOptions } from './scheduling/r2Store'
import type { PublishingOptions } from './routes'
import { createPostRecorder } from './recordPost'

export interface ComposedPublishing {
  options: PublishingOptions
  /** What Studio reads and writes for this profile, one line each, for the startup log. */
  describe: string[]
}

/** Throw when a configured path does not exist. */
function requirePath(path: string | undefined, what: string): void {
  if (path !== undefined && !existsSync(path)) throw new Error(`${what} not found: ${path}`)
}

/**
 * Publishing from `env` (relative paths against `cwd`). `apiBase` is where
 * the web app reaches this profile's API, for the preview URLs. `r2Options`
 * reach R2 (tests pass a simulated S3 API). Throws, with the reader's message,
 * on a setting it cannot use.
 */
export async function composePublishing(
  env: NodeJS.ProcessEnv,
  cwd: string,
  apiBase = '/api',
  r2Options: R2StoreOptions = {},
  instagramOptions: { fetch?: Fetch } = {},
): Promise<ComposedPublishing> {
  const project = projectConfigFromEnv(env, cwd)
  const datedFolders = datedFoldersFromEnv(env, cwd)
  const queue = queueConfigFromEnv(env, cwd)
  const planning = planningConfigFromEnv(env, cwd)
  const signals = signalsConfigFromEnv(env)
  const sameTheme = sameThemeConfigFromEnv(env, cwd)
  const scheduling = schedulingConfigFromEnv(env)
  const r2 = r2ConfigFromEnv(env)
  // The profile's day: scheduling, signals and attention count days in its time zone.
  const timeZone = scheduling.timeZone
  const today = () => todayIn(timeZone)
  if (planning) planning.today = today

  requirePath(project?.contentDir, 'content folder')
  requirePath(queue?.dir, 'queue folder')
  // The calendar reads the queue where scheduling writes it: R2 when configured, else the local folder.
  // R2 errors are problems of the calendar, never a stop; the local folder is checked once at startup.
  // Read the manifest once now, so an unknown version stops Studio at startup.
  if (queue && !r2) await readQueueCalendar(queue)
  requirePath(sameTheme?.ideasFile, 'ideas file')

  const sources: CalendarSource[] = []
  if (project) sources.push(() => readProjectCalendar(project))
  if (datedFolders.length > 0) sources.push(() => readDatedFolders(datedFolders))
  if (r2) sources.push(r2QueueSource(r2, r2Options))
  else if (queue) sources.push(() => readQueueCalendar(queue))

  const instagram = instagramConfigFromEnv(env)
  const known = sources.length > 0 ? mergeCalendars(sources) : emptyCalendar
  const candidates = candidatesConfigFromEnv(env, cwd)
  // Titles, hooks, captions and previews come from the post files, whatever source placed the post.
  const details = { contentDir: project?.contentDir, states: project?.states, rendersDir: candidates.rendersDir, datedFolders, apiBase }
  // Instagram runs after every other source, so its media match their posts, and before the
  // signal wrappers, so off-plan posts count for the reel quota and the themes.
  // With a connected queue, the token is the one the publisher keeps in the private bucket, read only.
  const token = r2 ? bucketToken(r2, r2Options, instagram?.token) : instagram?.token
  const captionOf = (post: CalendarPost) => readCaption(post, details)
  const instagramReader = token ? instagramMedia({ token, ...instagramOptions }) : undefined
  let placed = instagramReader ? withInstagram(known, { media: instagramReader, timeZone, captionOf }) : known
  // Readiness and attention see every source, Instagram included, and run before the signals.
  if (project) placed = withReadiness(placed, project)
  const attention = attentionConfigFromEnv(env, cwd, datedFolders)
  placed = withAttention(placed, { ...attention, today })
  let loadCalendar = withRenderCheck(
    withSlideLimit(withSignals(withPostDetails(placed, details), { ...signals, today }), {
      publishedFolders: attention.publishedFolders,
      today,
    }),
    { today },
  )
  if (sameTheme) loadCalendar = withSameThemeSignal(loadCalendar, { ...sameTheme, today })
  if (project) {
    const options = { ...project, ...candidates, apiBase, includePool: Boolean(planning), ideas: sameTheme?.ideasFile, sameTheme }
    loadCalendar = withCandidates(loadCalendar, options)
  }
  if (timeZone || instagramReader) {
    const calendar = loadCalendar
    loadCalendar = async () => ({
      ...(await calendar()),
      ...(timeZone && { timeZone }),
      ...(instagramReader && { instagramRefreshMs: MEDIA_CACHE_MS }),
    })
  }

  // Scheduling needs a queue store, where items go (R2 when configured, else the local queue
  // folder), and the project, which says what is approved.
  const queueStore = queueStoreFromConfig({ r2, queueDir: queue?.dir }, r2Options)
  const scheduler =
    queueStore && project ? createScheduler({ store: queueStore.store, loadCalendar: placed, files: details, config: scheduling }) : undefined
  if (scheduler) {
    const calendar = loadCalendar
    const problem = queueStore?.store.mediaProblem
    loadCalendar = async () => ({ ...(await calendar()), scheduling: { times: scheduling.times, ...(problem && { problem }) } })
  }
  if (scheduling.times.length > 0) {
    const calendar = loadCalendar
    loadCalendar = async () => ({ ...(await calendar()), slotTimes: scheduling.times })
  }

  // A post published outside Studio is recorded in the project, with or without a queue.
  const recorder = project ? createPostRecorder({ loadCalendar: placed, files: details, datedFolders, account: scheduling.account, timeZone, media: instagramReader }) : undefined
  if (recorder) {
    const calendar = loadCalendar
    loadCalendar = async () => ({ ...(await calendar()), recording: true })
  }

  const describe: string[] = []
  describe.push(project ? `Reading posts from ${project.contentDir}` : 'No project: set STUDIO_CONTENT to show posts')
  for (const folder of datedFolders) describe.push(`Reading scheduled ${folder.kind} folders from ${folder.dir}`)
  if (planning) describe.push('Local editorial changes enabled')
  if (r2) describe.push(`Reading the publishing queue from the R2 bucket ${r2.privateBucket}`)
  else if (queue) describe.push(`Reading the publishing queue from ${queue.dir}`)
  if (scheduler) describe.push(`Scheduling into ${queueStore?.where}`)
  if (sameTheme) describe.push(`Reading themes from ${sameTheme.ideasFile} (same theme under ${sameTheme.days} days)`)
  if (r2) describe.push(`Reading published media from Instagram with ${r2.privateBucket}/token.json`)
  else describe.push(instagram ? 'Reading published media from Instagram' : 'No Instagram token: the Instagram source is skipped')
  if (project && candidates.rendersDir) describe.push(`Reading Post briefs and Batch plans from ${candidates.rendersDir}`)
  if (timeZone) describe.push(`Counting days in ${timeZone}`)

  const rendersDir = candidates.rendersDir
  // The preview serves slides and the reel from the folders this profile's scheduling trusts, and nowhere else.
  const media = createMediaReader({ files: details, mediaRoots: scheduling.mediaRoots })
  return { options: { loadCalendar, scheduler, recorder, planning, media, findPreview: (id: string) => findPreview(rendersDir, id) }, describe }
}
