/** Where the program of an agent is. None is bundled, and an app may not have the PATH of the
 * user's shell: the PATH comes first, then the PATH of a login shell, then the usual folders. */

import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'

/** The computer the agent is looked for on. */
export interface Machine {
  env: NodeJS.ProcessEnv
  /** Where the programs usually are. */
  folders: string[]
}

export function thisMachine(): Machine {
  const home = homedir()
  return {
    env: process.env,
    folders: [
      '/opt/homebrew/bin',
      '/usr/local/bin',
      join(home, '.local', 'bin'),
      join(home, '.npm-global', 'bin'),
      join(home, '.bun', 'bin'),
    ],
  }
}

export function executable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function inFolders(folders: string[], name: string): string | undefined {
  const files = process.platform === 'win32' ? [`${name}.exe`, name] : [name]
  return folders.filter(isAbsolute).flatMap((folder) => files.map((file) => join(folder, file))).find(executable)
}

/** What `command -v` finds in a login shell. */
function inLoginShell(name: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  // The name goes into the text of a command: only a plain one may.
  if (process.platform === 'win32' || !/^\w[\w.-]*$/.test(name)) return Promise.resolve(undefined)
  return new Promise((done) => {
    const child = spawn(env.SHELL?.trim() || '/bin/sh', ['-lc', `command -v ${name}`], {
      env,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 10_000,
    })
    let out = ''
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child.on('error', () => done(undefined))
    child.on('close', () => {
      // The profile of the user may print lines of its own before it.
      const found = out.trim().split('\n').pop()!.trim()
      done(isAbsolute(found) && executable(found) ? found : undefined)
    })
  })
}

/** The absolute path of `name`; null when it is nowhere. */
export async function findProgram(name: string, machine: Machine): Promise<string | null> {
  if (isAbsolute(name)) return executable(name) ? name : null
  const path = machine.env.PATH?.split(delimiter) ?? []
  return inFolders(path, name) ?? (await inLoginShell(name, machine.env)) ?? inFolders(machine.folders, name) ?? null
}
