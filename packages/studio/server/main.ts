import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createStudioServer } from './app'
import { emptyCalendar, mergeCalendars, type CalendarSource } from './calendar'
import { datedFoldersFromEnv, projectConfigFromEnv } from './config'
import { readProjectCalendar } from './project'
import { readDatedFolders } from './sources/datedFolders'
import { signalsConfigFromEnv, withSignals, type SignalsConfig } from './signals'
import { candidatesConfigFromEnv, withCandidates } from './candidates'

const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 4321)
const staticDir = fileURLToPath(new URL('../dist', import.meta.url))
// `npm start` runs from the package folder; INIT_CWD is where the user ran npm.
const cwd = process.env.INIT_CWD ?? process.cwd()
const project = projectConfigFromEnv(process.env, cwd)
const datedFolders = datedFoldersFromEnv(process.env, cwd)

if (project && !existsSync(project.contentDir)) {
  console.error(`Studio: content folder not found: ${project.contentDir}`)
  process.exit(1)
}

let signals: SignalsConfig
try {
  signals = signalsConfigFromEnv(process.env)
} catch (error) {
  console.error(`Studio: ${(error as Error).message}`)
  process.exit(1)
}

const sources: CalendarSource[] = []
if (project) sources.push(() => readProjectCalendar(project))
if (datedFolders.length > 0) sources.push(() => readDatedFolders(datedFolders))

const withSignalsCalendar = withSignals(sources.length > 0 ? mergeCalendars(sources) : emptyCalendar, signals)
const candidates = candidatesConfigFromEnv(process.env, cwd)

const server = createStudioServer({
  staticDir,
  loadCalendar: project ? withCandidates(withSignalsCalendar, { ...project, ...candidates }) : withSignalsCalendar,
})

server.listen(port, host, () => {
  console.log(`Studio is running at http://${host}:${port}`)
  console.log(project ? `Reading posts from ${project.contentDir}` : 'No project: set STUDIO_CONTENT to show posts')
  for (const folder of datedFolders) console.log(`Reading scheduled ${folder.kind} folders from ${folder.dir}`)
  if (project && candidates.rendersDir) console.log(`Reading Post briefs and Batch plans from ${candidates.rendersDir}`)
})
