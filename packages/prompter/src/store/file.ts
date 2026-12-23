/** Reading and writing `bloopers.json`. Every change starts from what is on disk, so other sessions and hand edits are kept. */

import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BLOOPERS_FILE, parseBloopers, SCHEMA_VERSION, type Bloopers } from '../../../../contracts/bloopers/bloopers.ts'
import { Problem } from '../problem.ts'

/** The bloopers.json of the post in `folder`; null when it has none. */
export function readBloopers(folder: string): Bloopers | null {
  const path = join(folder, BLOOPERS_FILE)
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw unreadable(path, (error as Error).message)
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw unreadable(path, 'not valid JSON')
  }
  const read = parseBloopers(value)
  if (!read.ok) throw unreadable(path, read.reason)
  return read.file
}

const unreadable = (path: string, reason: string): Problem =>
  new Problem(
    `${path} cannot be read (${reason}): nothing is saved until it is fixed or moved away`,
    'Il file bloopers.json di questa bozza è rovinato: correggilo o spostalo. Finché resta così non posso salvare.',
  )

/** Applies `change` to the bloopers.json of the post in `folder` and replaces the file in one step: a crash leaves the old one or the new one. */
export function updateBloopers(folder: string, change: (file: Bloopers) => void): void {
  const file = readBloopers(folder) ?? { schema_version: SCHEMA_VERSION, sessions: [] }
  change(file)
  const path = join(folder, BLOOPERS_FILE)
  // Hidden, so that the forge never takes it for a source of the post.
  const temporary = join(folder, `.${BLOOPERS_FILE}.${process.pid}.tmp`)
  try {
    writeFileSync(temporary, `${JSON.stringify(file, null, 2)}\n`, { flush: true })
    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw new Problem(
      `${path} cannot be written (${(error as Error).message})`,
      'Non riesco a salvare nella bozza: controlla che la sua cartella sia ancora lì e che il disco non sia pieno.',
    )
  }
}
