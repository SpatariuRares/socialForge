import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createStudioServer } from './app'
import { projectConfigFromEnv, sameThemeConfigFromEnv } from './config'
import { readProjectCalendar } from './project'
import { withSameThemeSignal } from './signals/sameTheme'
import { emptyCalendar, type CalendarSource } from './calendar'

const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 4321)
const staticDir = fileURLToPath(new URL('../dist', import.meta.url))
// `npm start` runs from the package folder; INIT_CWD is where the user ran npm.
const project = projectConfigFromEnv(process.env, process.env.INIT_CWD ?? process.cwd())

if (project && !existsSync(project.contentDir)) {
  console.error(`Studio: content folder not found: ${project.contentDir}`)
  process.exit(1)
}

let sameTheme: ReturnType<typeof sameThemeConfigFromEnv>
try {
  sameTheme = sameThemeConfigFromEnv(process.env, process.env.INIT_CWD ?? process.cwd())
} catch (error) {
  console.error(`Studio: ${(error as Error).message}`)
  process.exit(1)
}
if (sameTheme && !existsSync(sameTheme.ideasFile)) {
  console.error(`Studio: ideas file not found: ${sameTheme.ideasFile}`)
  process.exit(1)
}

let loadCalendar: CalendarSource = project ? () => readProjectCalendar(project) : emptyCalendar
if (sameTheme) loadCalendar = withSameThemeSignal(loadCalendar, sameTheme)

const server = createStudioServer({ staticDir, loadCalendar })

server.listen(port, host, () => {
  console.log(`Studio is running at http://${host}:${port}`)
  console.log(project ? `Reading posts from ${project.contentDir}` : 'No project: set STUDIO_CONTENT to show posts')
  if (sameTheme) console.log(`Reading themes from ${sameTheme.ideasFile} (same theme under ${sameTheme.days} days)`)
})
