import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createStudioServer } from './app'
import { planningConfigFromEnv } from './publishing/planning/config'
import { emptyCalendar, mergeCalendars, type CalendarSource } from './publishing/calendar'
import { datedFoldersFromEnv, instagramConfigFromEnv, projectConfigFromEnv, queueConfigFromEnv, sameThemeConfigFromEnv } from './publishing/config'
import { readProjectCalendar } from './publishing/project'
import { readDatedFolders } from './publishing/sources/datedFolders'
import { withInstagram } from './publishing/sources/instagram'
import { r2QueueSource, readQueueCalendar } from './publishing/sources/queue'
import { signalsConfigFromEnv, withSignals } from './publishing/signals'
import { withSameThemeSignal } from './publishing/signals/sameTheme'
import { candidatesConfigFromEnv, withCandidates } from './publishing/candidates'
import { withPostDetails } from './publishing/details'
import { findPreview } from './publishing/preview'
import { createMediaReader } from './publishing/postMedia'
import { withAttention, withReadiness, withSlideLimit } from './publishing/attention'
import { attentionConfigFromEnv } from './publishing/attention/config'
import { createScheduler } from './publishing/scheduling'
import { schedulingConfigFromEnv } from './publishing/scheduling/config'
import { queueStoreFromConfig } from './publishing/scheduling/chooseStore'
import { r2ConfigFromEnv } from './publishing/scheduling/r2Store'

/** Stop Studio at startup with a message. */
function stop(message: string): never {
  console.error(`Studio: ${message}`)
  process.exit(1)
}

/** Stop Studio at startup when a configured path does not exist. */
function requirePath(path: string | undefined, what: string): void {
  if (path !== undefined && !existsSync(path)) stop(`${what} not found: ${path}`)
}

/** The value of a configuration reader, or stop Studio with its error. */
function orStop<T>(read: () => T): T {
  try {
    return read()
  } catch (error) {
    stop((error as Error).message)
  }
}

const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 4321)
const staticDir = fileURLToPath(new URL('../dist', import.meta.url))
// `npm start` runs from the package folder; INIT_CWD is where the user ran npm.
const cwd = process.env.INIT_CWD ?? process.cwd()
const project = projectConfigFromEnv(process.env, cwd)
const datedFolders = orStop(() => datedFoldersFromEnv(process.env, cwd))
const queue = queueConfigFromEnv(process.env, cwd)
const planning = orStop(() => planningConfigFromEnv(process.env, cwd))
const signals = orStop(() => signalsConfigFromEnv(process.env))
const sameTheme = orStop(() => sameThemeConfigFromEnv(process.env, cwd))
const scheduling = orStop(() => schedulingConfigFromEnv(process.env))
const r2 = orStop(() => r2ConfigFromEnv(process.env))

requirePath(project?.contentDir, 'content folder')
requirePath(queue?.dir, 'queue folder')
// The calendar reads the queue where scheduling writes it: R2 when configured, else the local folder.
// R2 errors are problems of the calendar, never a stop; the local folder is checked once at startup.
if (queue && !r2) {
  // Read the manifest once now, so an unknown version stops Studio at startup.
  await readQueueCalendar(queue).catch((error: Error) => stop(error.message))
}
requirePath(sameTheme?.ideasFile, 'ideas file')

const sources: CalendarSource[] = []
if (project) sources.push(() => readProjectCalendar(project))
if (datedFolders.length > 0) sources.push(() => readDatedFolders(datedFolders))
if (r2) sources.push(r2QueueSource(r2))
else if (queue) sources.push(() => readQueueCalendar(queue))

const instagram = instagramConfigFromEnv(process.env)
const known = sources.length > 0 ? mergeCalendars(sources) : emptyCalendar
const candidates = candidatesConfigFromEnv(process.env, cwd)
// Titles, hooks, captions and previews come from the post files, whatever source placed the post.
const details = { contentDir: project?.contentDir, states: project?.states, rendersDir: candidates.rendersDir, datedFolders }
// Instagram runs after every other source, so its media match their posts, and before the
// signal wrappers, so off-plan posts count for the reel quota and the themes.
let placed = instagram ? withInstagram(known, instagram) : known
// Readiness and attention see every source, Instagram included, and run before the signals.
if (project) placed = withReadiness(placed, project)
const attention = attentionConfigFromEnv(process.env, cwd, datedFolders)
placed = withAttention(placed, attention)
let loadCalendar = withSlideLimit(withSignals(withPostDetails(placed, details), signals), { publishedFolders: attention.publishedFolders })
if (sameTheme) loadCalendar = withSameThemeSignal(loadCalendar, sameTheme)
if (project) loadCalendar = withCandidates(loadCalendar, { ...project, ...candidates, includePool: Boolean(planning), ideas: sameTheme?.ideasFile, sameTheme })

// Scheduling needs a queue store, where items go (R2 when configured, else the local queue
// folder), and the project, which says what is approved.
const queueStore = queueStoreFromConfig({ r2, queueDir: queue?.dir })
const scheduler =
  queueStore && project
    ? createScheduler({ store: queueStore.store, loadCalendar: placed, files: details, config: scheduling })
    : undefined
if (scheduler) {
  const calendar = loadCalendar
  loadCalendar = async () => ({ ...(await calendar()), scheduling: { times: scheduling.times } })
}

// The preview serves slides and the reel from the folders scheduling trusts, and nowhere else.
const media = createMediaReader({ files: details, mediaRoots: scheduling.mediaRoots })
const server = createStudioServer({
  staticDir,
  loadCalendar,
  scheduler,
  planning,
  media,
  findPreview: (id: string) => findPreview(candidates.rendersDir, id),
})

// Drain local edits before the desktop launcher reconnects the publishing queue.
if (planning) {
  const close = () => server.close()
  process.once('SIGINT', close)
  process.once('SIGTERM', close)
}

server.listen(port, host, () => {
  console.log(`Studio is running at http://${host}:${port}`)
  console.log(project ? `Reading posts from ${project.contentDir}` : 'No project: set STUDIO_CONTENT to show posts')
  for (const folder of datedFolders) console.log(`Reading scheduled ${folder.kind} folders from ${folder.dir}`)
  if (planning) console.log('Local editorial changes enabled')
  if (r2) console.log(`Reading the publishing queue from the R2 bucket ${r2.privateBucket}`)
  else if (queue) console.log(`Reading the publishing queue from ${queue.dir}`)
  if (scheduler) console.log(`Scheduling into ${queueStore?.where}`)
  if (sameTheme) console.log(`Reading themes from ${sameTheme.ideasFile} (same theme under ${sameTheme.days} days)`)
  console.log(instagram ? 'Reading published media from Instagram' : 'No Instagram token: the Instagram source is skipped')
  if (project && candidates.rendersDir) console.log(`Reading Post briefs and Batch plans from ${candidates.rendersDir}`)
})
