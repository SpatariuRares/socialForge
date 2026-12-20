import { fileURLToPath } from 'node:url'
import { createStudioServer, type StudioProfile } from './app'
import { profilesFromEnv, secretName } from './profiles'
import { composePublishing } from './publishing/compose'
import { connectProfile, profileQueuesOnR2 } from './credentials/connection'
import { openKeyring } from './credentials/keyring'
import type { OpenedStore } from './credentials/store'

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
// The OS credential store holds the R2 keys entered in Studio; it is opened only when a profile queues on R2.
const store: OpenedStore = configs.some((config) => profileQueuesOnR2(config.env))
  ? await openKeyring()
  : { available: false, name: 'credential store', reason: 'no profile queues on R2' }
for (const config of configs) {
  // A single profile keeps today's unprefixed URLs; with several, each points at its own API.
  const apiBase = single ? '/api' : `/api/p/${config.id}`
  const keyVariables = (['STUDIO_R2_ACCESS_KEY_ID', 'STUDIO_R2_SECRET_ACCESS_KEY'] as const).map((name) =>
    single ? name : secretName(name, config.id),
  ) as [string, string]
  try {
    const { publishing, describe, credentials } = await connectProfile({
      profile: config.id,
      env: config.env,
      store,
      keyVariables,
      compose: (env) => composePublishing(env, config.cwd, apiBase),
    })
    profiles.push({ id: config.id, label: config.label, publishing, credentials })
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
