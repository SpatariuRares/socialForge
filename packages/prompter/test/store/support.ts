/** What the tests of the store share: temporary folders. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { onTestFinished } from 'vitest'

/** A temporary folder, gone when the test ends. */
export function folder(): string {
  const path = mkdtempSync(join(tmpdir(), 'prompter-store-'))
  onTestFinished(() => rmSync(path, { recursive: true, force: true }))
  return path
}

export function write(path: string, content: string | object): string {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content))
  return path
}
