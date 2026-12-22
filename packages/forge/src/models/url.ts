/**
 * `urllib.parse.urlsplit(url).hostname` of Python 3.14, the one part of a URL the blocks show (the
 * site of a source): the scheme and the netloc as urlsplit finds them, the host after the user
 * and before the port, lower case, None without one.
 */

import { lower, PyException, typeError, typeName, truthy, attributeError, type Py } from './py.ts'

const C0_OR_SPACE = /^[\u0000-\u0020]+/
const SCHEME_CHARS = /^[A-Za-z0-9+\-.]+$/

export interface Split {
  scheme: string
  netloc: string
  path: string
  query: string
  fragment: string
}

/** urlsplit(url) of a str; null for the falsy non-strs urlsplit reads as empty bytes. */
export function urlsplit(url: Py | undefined): Split | null {
  if (typeof url !== 'string') {
    // urlsplit is cached by its arguments (lru_cache): a list or a dict is not hashable. A falsy
    // value counts as empty bytes; any other is decoded, which only bytes can be.
    if (Array.isArray(url) || url instanceof Map) throw typeError(`unhashable type: '${typeName(url)}'`)
    if (!truthy(url)) return null
    throw attributeError(url, 'decode')
  }
  let rest = url.replace(C0_OR_SPACE, '').replace(/[\t\r\n]/g, '')
  let scheme = ''
  let netloc = ''
  let query = ''
  let fragment = ''
  const colon = rest.indexOf(':')
  if (colon > 0 && /^[A-Za-z]/.test(rest) && SCHEME_CHARS.test(rest.slice(0, colon))) {
    scheme = rest.slice(0, colon).toLowerCase()
    rest = rest.slice(colon + 1)
  }
  if (rest.startsWith('//')) {
    let end = rest.length
    for (const delimiter of '/?#') {
      const at = rest.indexOf(delimiter, 2)
      if (at >= 0) end = Math.min(end, at)
    }
    netloc = rest.slice(2, end)
    rest = rest.slice(end)
    if (netloc.includes('[') !== netloc.includes(']')) throw new PyException('ValueError', 'Invalid IPv6 URL')
    if (netloc.includes('[')) {
      const hostAndPort = netloc.slice(netloc.lastIndexOf('@') + 1)
      const open = hostAndPort.indexOf('[')
      if (open > 0) throw new PyException('ValueError', 'Invalid IPv6 URL')
      if (open === 0) {
        const after = hostAndPort.slice(hostAndPort.indexOf(']') + 1)
        if (after && !after.startsWith(':')) throw new PyException('ValueError', 'Invalid IPv6 URL')
      }
    }
  }
  const hash = rest.indexOf('#')
  if (hash >= 0) {
    fragment = rest.slice(hash + 1)
    rest = rest.slice(0, hash)
  }
  const question = rest.indexOf('?')
  if (question >= 0) {
    query = rest.slice(question + 1)
    rest = rest.slice(0, question)
  }
  checkNetloc(netloc)
  return { scheme, netloc, path: rest, query, fragment }
}

/** urlsplit(url).hostname */
export function hostname(url: Py | undefined): string | null {
  const split = urlsplit(url)
  if (split === null) return null
  const info = split.netloc.slice(split.netloc.lastIndexOf('@') + 1)
  let host: string
  const bracket = info.indexOf('[')
  if (bracket >= 0) {
    const inside = info.slice(bracket + 1)
    const close = inside.indexOf(']')
    host = close >= 0 ? inside.slice(0, close) : inside
  } else {
    const port = info.indexOf(':')
    host = port >= 0 ? info.slice(0, port) : info
  }
  if (!host) return null
  const percent = host.indexOf('%')
  return percent >= 0 ? lower(host.slice(0, percent)) + host.slice(percent) : lower(host)
}

/** urllib.parse._checknetloc: a netloc whose NFKC form gains a separator is refused. */
function checkNetloc(netloc: string): void {
  if (/^[\u0000-\u007f]*$/.test(netloc)) return
  const plain = netloc.replace(/[@:#?]/g, '')
  const normalized = plain.normalize('NFKC')
  if (plain === normalized) return
  for (const char of '/?#@:') {
    if (normalized.includes(char)) throw new PyException('ValueError', `netloc '${netloc}' contains invalid characters under NFKC normalization`)
  }
}

/** The site of a URL as the blocks show it: its host without «www.». */
export function site(url: Py | undefined): string {
  const host = hostname(url)
  if (host === null) throw attributeError(null, 'removeprefix')
  return host.startsWith('www.') ? host.slice(4) : host
}
