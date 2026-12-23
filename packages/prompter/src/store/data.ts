/** Where the prompter keeps what must stay out of the project: the audio of the sessions. */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** The prompter's folder in the user's data folder; PROMPTER_DATA names another one. */
export function dataFolder(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.PROMPTER_DATA) return resolve(env.PROMPTER_DATA)
  const base =
    platform === 'darwin' ? join(homedir(), 'Library', 'Application Support')
    : platform === 'win32' ? env.APPDATA || join(homedir(), 'AppData', 'Roaming')
    : env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  return join(base, 'social-forge', 'prompter')
}

export const sessionsFolder = (): string => join(dataFolder(), 'sessions')

/** The audio of session `id` (a colon is not allowed in a Windows file name). */
export const audioFileOf = (id: string): string => join(sessionsFolder(), `${id.replaceAll(':', '-')}.wav`)
