import { fileURLToPath } from 'node:url'
import { openKeyring } from './credentials/keyring'
import { startStudio } from './studio'
import { closeOnSignals } from './stop'

const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 4321)
const staticDir = fileURLToPath(new URL('../dist', import.meta.url))
// `npm start` runs from the package folder; INIT_CWD is where the user ran npm.
const cwd = process.env.INIT_CWD ?? process.cwd()

let studio: Awaited<ReturnType<typeof startStudio>>
try {
  studio = await startStudio({ env: process.env, cwd, staticDir, openStore: openKeyring })
} catch (error) {
  console.error(`Studio: ${(error as Error).message}`)
  process.exit(1)
}
const { server } = studio

// Drain local edits before Studio stops, however many Ctrl+C arrive.
closeOnSignals(process, server)

server.listen(port, host, () => {
  console.log(`Studio is running at http://${host}:${port}`)
  console.log(studio.source)
  const described = studio.describe()
  for (const { label, lines } of described) {
    if (described.length > 1) console.log(`Profile ${label}:`)
    for (const line of lines) console.log(described.length > 1 ? `  ${line}` : line)
  }
})
