// The examples of contracts/bloopers, as the prompter and the agent of the montage read them.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { parseBloopers } from '../../../../contracts/bloopers/bloopers.ts'

const examples = fileURLToPath(new URL('../../../../contracts/bloopers/examples/', import.meta.url))
const example = (kind: string, name: string): unknown => JSON.parse(readFileSync(join(examples, kind, `bloopers-${name}.json`), 'utf8'))
const names = (kind: string) => readdirSync(join(examples, kind)).map((name) => name.replace(/^bloopers-(.*)\.json$/, '$1'))

/** Why each invalid example is refused. */
const REASONS: Record<string, string> = {
  'unknown-version': 'unknown schema_version 2',
  'sessions-not-a-list': '`sessions` is not a list',
  'session-without-offset': 'session 1: `id` is not an ISO 8601 moment with its offset',
  'unknown-kind': 'session 1, moment 1: `kind` is not stumble, repetition or note',
  'span-not-two-numbers': 'session 1, moment 1: `session` is not two seconds, from and to',
  'clip-without-its-file': 'session 1, moment 1: `clip` is not a place in a file, or null',
  'unknown-verdict': 'session 1, moment 1: `verdict` is not keep, drop or null',
  'stumble-without-words': 'session 1, moment 1: `words` is not a list of words',
  'director-note-without-text': 'session 1, director note 1: `text` is not text',
  'director-note-without-a-place': 'session 1, director note 1: `places` is not a list with at least one place',
}

test.each(names('valid'))('the valid example %s is read whole, unknown fields included', (name) => {
  expect(parseBloopers(example('valid', name))).toEqual({ ok: true, file: example('valid', name) })
})

test.each(names('invalid'))('the invalid example %s is refused with its reason', (name) => {
  expect(parseBloopers(example('invalid', name))).toEqual({ ok: false, reason: REASONS[name] })
})

describe('what no example shows', () => {
  const session = { id: '2026-12-23T18:30:00+01:00', clips: [], moments: [] as unknown[], director: null }
  const repetition = { id: 1, kind: 'repetition', session: [1, 2], clip: null, said: 'si parte' }

  test.each([
    ['not an object', [], 'not an object'],
    ['no version', { sessions: [] }, 'unknown schema_version undefined'],
    ['a session twice', { schema_version: 1, sessions: [session, session] }, 'session 2: `id` is already taken'],
    ['a moment twice', { schema_version: 1, sessions: [{ ...session, moments: [repetition, repetition] }] }, 'session 1, moment 2: `id` is already taken'],
    ['a span that ends before it starts', { schema_version: 1, sessions: [{ ...session, moments: [{ ...repetition, clip: { file: 'take1.mp4', span: [3, 2] } }] }] }, 'session 1, moment 1: `clip.span` is not two seconds, from and to'],
    ['a session with one clip, as in a draft of this contract', { schema_version: 1, sessions: [{ id: session.id, clip: null, moments: [], director: null }] }, 'session 1: `clips` is not a list of file names'],
  ])('%s is refused', (_, value, expected) => {
    expect(parseBloopers(value)).toEqual({ ok: false, reason: expected })
  })
})
