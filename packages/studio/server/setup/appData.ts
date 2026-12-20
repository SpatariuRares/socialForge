/**
 * Where Studio keeps its own files (the profiles): the operating system's app
 * data folder. `STUDIO_APP_DATA` replaces it, for tests and for a second
 * Studio with its own profiles.
 */
import { homedir } from 'node:os'
import { posix, resolve, win32 } from 'node:path'

export function appDataDir(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  const override = env.STUDIO_APP_DATA?.trim()
  if (override) return resolve(override)
  if (platform === 'win32') return win32.join(env.APPDATA?.trim() || win32.join(home, 'AppData', 'Roaming'), 'Social Forge Studio')
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', 'Social Forge Studio')
  return posix.join(env.XDG_CONFIG_HOME?.trim() || posix.join(home, '.config'), 'social-forge-studio')
}
