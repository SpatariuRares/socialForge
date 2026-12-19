import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createStudioServer } from './app'
import { emptyCalendar, mergeCalendars, type CalendarSource } from './calendar'
import { datedFoldersFromEnv, instagramConfigFromEnv, projectConfigFromEnv, queueConfigFromEnv, sameThemeConfigFromEnv } from './config'
import { readProjectCalendar } from './project'
import { readDatedFolders } from './sources/datedFolders'
import { withInstagram } from './sources/instagram'
import { readQueueCalendar } from './sources/queue'
import { signalsConfigFromEnv, withSignals, type SignalsConfig } from './signals'
import { withSameThemeSignal } from './signals/sameTheme'
import { candidatesConfigFromEnv, withCandidates } from './candidates'

const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 4321)
const staticDir = fileURLToPath(new URL('../dist', import.meta.url))
// `npm start` runs from the package folder; INIT_CWD is where the user ran npm.
const cwd = process.env.INIT_CWD ?? process.cwd()
const project = projectConfigFromEnv(process.env, cwd)
const datedFolders = datedFoldersFromEnv(process.env, cwd)
const queue = queueConfigFromEnv(process.env, cwd)

if (project && !existsSync(project.contentDir)) {
  console.error(`Studio: content folder not found: ${project.contentDir}`)
  process.exit(1)
}

if (queue && !existsSync(queue.dir)) {
  console.error(`Studio: queue folder not found: ${queue.dir}`)
  process.exit(1)
}
if (queue) {
  // Read the manifest once now, so an unknown version stops Studio at startup.
  await readQueueCalendar(queue).catch((error: Error) => {
    console.error(`Studio: ${error.message}`)
    process.exit(1)
  })
}

let signals: SignalsConfig
let sameTheme: ReturnType<typeof sameThemeConfigFromEnv>
try {
  signals = signalsConfigFromEnv(process.env)
  sameTheme = sameThemeConfigFromEnv(process.env, cwd)
} catch (error) {
  console.error(`Studio: ${(error as Error).message}`)
  process.exit(1)
}
if (sameTheme && !existsSync(sameTheme.ideasFile)) {
  console.error(`Studio: ideas file not found: ${sameTheme.ideasFile}`)
  process.exit(1)
}

const sources: CalendarSource[] = []
if (project) sources.push(() => readProjectCalendar(project))
if (datedFolders.length > 0) sources.push(() => readDatedFolders(datedFolders))
if (queue) sources.push(() => readQueueCalendar(queue))

const instagram = instagramConfigFromEnv(process.env)
const known = sources.length > 0 ? mergeCalendars(sources) : emptyCalendar
// Instagram runs after every other source, so its media match their posts, and before the
// signal wrappers, so off-plan posts count for the reel quota and the themes.
let loadCalendar = withSignals(instagram ? withInstagram(known, instagram) : known, signals)
if (sameTheme) loadCalendar = withSameThemeSignal(loadCalendar, sameTheme)
const candidates = candidatesConfigFromEnv(process.env, cwd)
if (project) loadCalendar = withCandidates(loadCalendar, { ...project, ...candidates })

const server = createStudioServer({ staticDir, loadCalendar })

server.listen(port, host, () => {
  console.log(`Studio is running at http://${host}:${port}`)
  console.log(project ? `Reading posts from ${project.contentDir}` : 'No project: set STUDIO_CONTENT to show posts')
  for (const folder of datedFolders) console.log(`Reading scheduled ${folder.kind} folders from ${folder.dir}`)
  if (queue) console.log(`Reading the publishing queue from ${queue.dir}`)
  if (sameTheme) console.log(`Reading themes from ${sameTheme.ideasFile} (same theme under ${sameTheme.days} days)`)
  console.log(instagram ? 'Reading published media from Instagram' : 'No Instagram token: the Instagram source is skipped')
  if (project && candidates.rendersDir) console.log(`Reading Post briefs and Batch plans from ${candidates.rendersDir}`)
})
