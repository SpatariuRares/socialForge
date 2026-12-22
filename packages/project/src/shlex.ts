/**
 * Python's shlex.split(s) (POSIX mode, whitespace split, no comments), step for step: how
 * ReelForge splits a `facts_command` written as a string. A quote left open or a backslash at the
 * end stops with Python's ValueError text.
 */

const WHITESPACE = ' \t\r\n'
const QUOTES = `'"`

/** shlex.split(s) */
export function split(s: string): string[] {
  const chars = [...s]
  let at = 0
  let state: string | null = ' '
  const tokens: string[] = []
  for (;;) {
    let token = ''
    let quoted = false
    let escapedState = ' '
    for (;;) {
      const next = at < chars.length ? chars[at++]! : ''
      if (state === null) {
        token = ''
        break
      }
      if (state === ' ') {
        if (!next) {
          state = null
          break
        } else if (WHITESPACE.includes(next)) {
          if (token || quoted) break
          continue
        } else if (next === '\\') {
          escapedState = 'a'
          state = next
        } else if (QUOTES.includes(next)) {
          state = next
        } else {
          token = next
          state = 'a'
        }
      } else if (QUOTES.includes(state)) {
        quoted = true
        if (!next) throw new Error('No closing quotation')
        if (next === state) state = 'a'
        else if (next === '\\' && state === '"') {
          escapedState = state
          state = next
        } else token += next
      } else if (state === '\\') {
        if (!next) throw new Error('No escaped character')
        if (QUOTES.includes(escapedState) && next !== state && next !== escapedState) token += state
        token += next
        state = escapedState
      } else {
        if (!next) {
          state = null
          break
        } else if (WHITESPACE.includes(next)) {
          state = ' '
          if (token || quoted) break
          continue
        } else if (QUOTES.includes(next)) {
          state = next
        } else if (next === '\\') {
          escapedState = 'a'
          state = next
        } else token += next
      }
    }
    if (!quoted && token === '') return tokens
    tokens.push(token)
  }
}
