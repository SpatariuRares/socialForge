/**
 * Whether this system lets the tests create symbolic links. Windows refuses
 * them to an ordinary user without Developer Mode (EPERM); there the tests
 * that need one are skipped, with this reason, instead of failing.
 */
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function probe(): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'studio-symlink-probe-'))
  try {
    symlinkSync(dir, join(dir, 'link'), 'dir')
    return true
  } catch {
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export const symlinksForbidden = !probe()
export const SYMLINK_REASON = 'this system refuses symbolic links (Windows without Developer Mode)'

/** Skip the current test when the system refuses symbolic links: call it from the test or its `beforeEach`. */
export function needsSymlinks(context: { skip: (condition: boolean, note?: string) => void }): void {
  context.skip(symlinksForbidden, SYMLINK_REASON)
}
