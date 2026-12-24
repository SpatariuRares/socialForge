import { homedir } from 'node:os'
import { join } from 'node:path'
import { run } from './cli.ts'
import { voxcpm2 } from './engine.ts'

try {
  const result = run(process.argv.slice(2), {
    cwd: process.env.INIT_CWD || process.cwd(),
    home: process.env.VOICE_CLONE_HOME || join(homedir(), '.local', 'share', 'social-forge', 'voice-clone'),
    engine: voxcpm2,
  })
  console.log(result)
} catch (error) {
  console.error('voice-clone:', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
