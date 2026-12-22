/**
 * Files read as Python reads them: `json.loads(Path(path).read_text())`, a file that cannot be
 * read raising the OSError Python would (FileNotFoundError, IsADirectoryError, …) with its
 * message, so a caller that catches it as reader_test does sees the same error.
 */

import { py as projectPy, pyjson, pypath } from '@social-forge/project'
import { PyException, type Py } from './py.ts'

const OSERRORS: Readonly<Record<string, string>> = {
  ENOENT: 'FileNotFoundError',
  EISDIR: 'IsADirectoryError',
  ENOTDIR: 'NotADirectoryError',
  EACCES: 'PermissionError',
  EPERM: 'PermissionError',
}

/** Path(path).read_text() */
export function readText(path: string): string {
  try {
    return pypath.readText(path)
  } catch (error) {
    const type = OSERRORS[(error as NodeJS.ErrnoException).code ?? '']
    if (type === undefined) throw error
    throw new PyException(type, projectPy.oserror(error, path))
  }
}

/** json.loads(Path(path).read_text()) */
export function readJson(path: string): Py {
  return pyjson.loads(readText(path))
}
