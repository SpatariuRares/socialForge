/**
 * The Publishing area of one profile, built from its `STUDIO_*` settings:
 * its calendar sources, its scheduler, its planning and its media reader. Everything is built
 * per call, so two profiles share no source, store, mutex or cache.
 */
import { existsSync } from 'node:fs'
import { todayIn } from '../../shared/timeZone'
import { planningConfigFromEnv } from './planning/config'
import { datedFoldersFromEnv, instagramConfigFromEnv, projectConfigFromEnv, queueConfigFromEnv, readingScheduleFromEnv, sameThemeConfigFromEnv } from './config'
import { instagramMediaFiles, type Fetch } from './sources/instagram'
import { bucketToken } from './sources/instagramToken'
import { readQueueCalendar } from './sources/queue'
import { signalsConfigFromEnv } from './signals'
import { candidatesConfigFromEnv } from './candidates'
import { findPreview } from './preview'
import { createMediaReader } from './postMedia'
import { attentionConfigFromEnv } from './attention/config'
import { createScheduler } from './scheduling'
import { schedulingConfigFromEnv } from './scheduling/config'
import { queueStoreFromConfig } from './scheduling/chooseStore'
import { r2ConfigFromEnv, type R2StoreOptions } from './scheduling/r2Store'
import type { PublishingOptions } from './routes'
import { createPostRecorder } from './recordPost'
import { createProfileCalendar } from './profileCalendar'
import { followPath } from './followList'
import { offPlanAnalytics } from '../analytics/offPlan'
import { readingScheduleLabel } from '../../shared/setup'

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
  const readingSchedule = readingScheduleFromEnv(env)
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

  const instagram = instagramConfigFromEnv(env)
  const candidates = candidatesConfigFromEnv(env, cwd)
  // With a connected queue, the token is the one the publisher keeps in the private bucket, read only.
  const token = r2 ? bucketToken(r2, r2Options, instagram?.token) : instagram?.token
  // Scheduling needs a queue store, where items go (R2 when configured, else the local queue
  // folder), and the project, which says what is approved.
  const queueStore = queueStoreFromConfig({ r2, queueDir: queue?.dir }, r2Options)
  const schedules = Boolean(queueStore && project)
  const problem = queueStore?.store.mediaProblem
  const calendar = createProfileCalendar(
    {
      project, datedFolders, queue, r2, signals, sameTheme, candidates, planning, apiBase, timeZone, today,
      attention: attentionConfigFromEnv(env, cwd, datedFolders),
      scheduling: schedules ? { times: scheduling.times, ...(problem && { problem }) } : undefined,
      slotTimes: scheduling.times,
      // A post published outside Studio is recorded in the project, with or without a queue.
      recording: Boolean(project),
      readingSchedule,
    },
    { r2: r2Options, instagram: token ? { token, ...instagramOptions } : undefined },
  )
  const files = calendar.files
  const scheduler =
    queueStore && project ? createScheduler({ store: queueStore.store, loadCalendar: calendar.forScheduling, files, config: scheduling }) : undefined
  const recorder = project
    ? createPostRecorder({ loadCalendar: calendar.forScheduling, files, datedFolders, account: scheduling.account, timeZone, media: calendar.instagram })
    : undefined
  const loadCalendar = calendar.forDisplay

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
  if (r2) describe.push(`Insights read at ${readingScheduleLabel(readingSchedule)} (${followPath(r2)})`)

  const rendersDir = candidates.rendersDir
  // The preview serves slides and the reel from the folders this profile's scheduling trusts, and nowhere else.
  // An off-plan post has no files on disk: its preview reads them from Instagram.
  const media = createMediaReader({
    files, mediaRoots: scheduling.mediaRoots, ...(token && { instagram: instagramMediaFiles({ token, ...instagramOptions }) }),
  })
  // Off-plan posts have no folder: their rows come from the collector's readings.
  const analytics = project && {
    contentDir: project.contentDir,
    ...(calendar.readings && { offPlan: offPlanAnalytics(calendar.forScheduling, calendar.readings) }),
    // The weekly report reads weeks in the profile's time zone and names its account.
    ...(timeZone && { timeZone }),
    ...(scheduling.account && { handle: scheduling.account }),
    today,
  }
  return { options: { loadCalendar, today, scheduler, recorder, planning, media, analytics, findPreview: (id: string) => findPreview(rendersDir, id) }, describe }
}
