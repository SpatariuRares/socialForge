import { fileURLToPath } from 'node:url'
import { createStudioServer, type StudioProfile } from './app'
import { profilesFromEnv } from './profiles'
import { composePublishing } from './publishing/compose'

/** Stop Studio at startup with a message. */
function stop(message: string): never {
  console.error(`Studio: ${message}`)
  process.exit(1)
}

const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 4321)
const staticDir = fileURLToPath(new URL('../dist', import.meta.url))
// `npm start` runs from the package folder; INIT_CWD is where the user ran npm.
const cwd = process.env.INIT_CWD ?? process.cwd()

// One profile from the environment, as always, unless STUDIO_PROFILES names a profiles file.
let configs: ReturnType<typeof profilesFromEnv> = []
try {
  configs = profilesFromEnv(process.env, cwd)
} catch (error) {
  stop((error as Error).message)
}
const single = configs.length === 1
const profiles: StudioProfile[] = []
const described: { label: string; lines: string[] }[] = []
for (const config of configs) {
  // A single profile keeps today's unprefixed URLs; with several, each points at its own API.
  const apiBase = single ? '/api' : `/api/p/${config.id}`
  try {
    const { options, describe } = await composePublishing(config.env, config.cwd, apiBase)
    profiles.push({ id: config.id, label: config.label, publishing: options })
    described.push({ label: config.label, lines: describe })
  } catch (error) {
    stop(single ? (error as Error).message : `profile ${config.id}: ${(error as Error).message}`)
  }
}

const server = createStudioServer({ staticDir, profiles })

// Drain local edits before the desktop launcher reconnects the publishing queue.
if (profiles.some((profile) => profile.publishing.planning)) {
  const close = () => server.close()
  process.once('SIGINT', close)
  process.once('SIGTERM', close)
}

server.listen(port, host, () => {
  console.log(`Studio is running at http://${host}:${port}`)
  for (const { label, lines } of described) {
    if (!single) console.log(`Profile ${label}:`)
    for (const line of lines) console.log(single ? line : `  ${line}`)
  }
})
