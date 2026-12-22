// What composed() gives when the post has no copy.json: Python's FileNotFoundError, which
// reader_test does not catch (the harness of the port compared it with ReelForge byte for byte).
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { composed, openScope, PyException } from '../../src/models/index.ts'
import { fixture } from './helpers.ts'

it('raises FileNotFoundError for a post folder without copy.json', async () => {
  const root = fixture('pack')
  mkdirSync(join(root, 'content/drafts/empty'), { recursive: true })
  const scope = await openScope(root)
  const error = (() => {
    try {
      composed('empty', scope)
    } catch (found) {
      return found
    }
  })()
  expect(error).toBeInstanceOf(PyException)
  expect((error as PyException).type).toBe('FileNotFoundError')
  expect((error as PyException).message).toBe(`[Errno 2] No such file or directory: '${join(root, 'content/drafts/empty/copy.json')}'`)
})
