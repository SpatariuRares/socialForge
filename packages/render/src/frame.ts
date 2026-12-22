/**
 * The root of the fragment of a block, found as ReelForge's `_FrameRoot` finds it with Python's
 * html.parser (3.14, convert_charrefs=False, fed once and never closed): the first start tag with
 * `data-block="<block>"`, or, if none, a first element that is a <section> with data-start and
 * data-duration and no data-block (the legacy root). Only the start tags are read; the tokenizer
 * skips comments, declarations, processing instructions, character references and the raw text of
 * script and style as html.parser does, and stops where it would wait for more input.
 */

import type { Num } from '@social-forge/models'
import { g, sub } from './text.ts'

const STARTTAG_OPEN = /<[a-zA-Z]/y
const ENDTAG_OPEN = /<\/[a-zA-Z]/y
const COMMENT_CLOSE = /--!?>/g
const COMMENT_ABRUPT = /-?>/y
const TAGFIND = /([a-zA-Z][^\t\n\r\f />]*)(?:[\t\n\r\f ]|\/(?!>))*/y
const ATTRFIND = /((?<=['"\t\n\r\f /])[^\t\n\r\f />][^\t\n\r\f /=>]*)([\t\n\r\f ]*=[\t\n\r\f ]*('[^']*'|"[^"]*"|(?!['"])[^>\t\n\r\f ]*))?(?:[\t\n\r\f ]|\/(?!>))*/y
const LOCATETAGEND =
  /[a-zA-Z][^\t\n\r\f />]*[\t\n\r\f /]*(?:(?<=['"\t\n\r\f /])[^\t\n\r\f />][^\t\n\r\f /=>]*(?:[\t\n\r\f ]*=[\t\n\r\f ]*(?:'[^']*'|"[^"]*"|(?!['"])[^>\t\n\r\f ]*))?[\t\n\r\f /]*)*>?/y
const CHARREF = /&#(?:[0-9]+|[xX][0-9a-fA-F]+)[^0-9a-fA-F]/y
const INCOMPLETE_CHARREF = /&#(?:[0-9]|[xX][0-9a-fA-F])/y
const ENTITYREF = /&([a-zA-Z][-.a-zA-Z0-9]*)[^a-zA-Z0-9]/y
const INCOMPLETE = /&[a-zA-Z#]/y
const RAWTEXT = ['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext']
const RCDATA = ['textarea', 'title']
const NAMED: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

const at = (pattern: RegExp, text: string, index: number): RegExpExecArray | null => {
  pattern.lastIndex = index
  return pattern.exec(text)
}

/** html.parser's unescape of an attribute value, for the entities a template may use. */
function unescaped(value: string): string {
  return value.replace(/&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*)[;=]?/g, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code)
    }
    return NAMED[name] ?? whole
  })
}

interface StartTag {
  index: number
  text: string
  tag: string
  attrs: Array<[string, string | null]>
}

/** The start tags of `source`, in order, as html.parser reports them to handle_starttag. */
export function startTags(source: string): StartTag[] {
  const found: StartTag[] = []
  const n = source.length
  let cdata: string | null = null
  let i = 0
  while (i < n) {
    let j: number
    if (cdata) {
      const close = new RegExp(`</${cdata}(?=[\\t\\n\\r\\f />])`, 'ig')
      close.lastIndex = i
      const found: RegExpExecArray | null = close.exec(source)
      if (!found) break
      j = found.index
    } else {
      const next = source.slice(i).search(/[&<]/)
      if (next < 0) break
      j = i + next
    }
    i = j
    if (source.startsWith('<', i)) {
      let k: number
      if (!cdata && at(STARTTAG_OPEN, source, i)) {
        const end = at(LOCATETAGEND, source, i + 1)!
        const stop = end.index + end[0].length
        if (source[stop - 1] !== '>') break
        const tag: RegExpExecArray = at(TAGFIND, source, i + 1)!
        const name: string = tag[1]!.toLowerCase()
        const attrs: Array<[string, string | null]> = []
        let p = tag.index + tag[0].length
        while (p < stop) {
          const attr = at(ATTRFIND, source, p)
          if (!attr || attr[0].length === 0) break
          let value: string | null = attr[3] ?? null
          if (!attr[2]) value = null
          else if (value !== null && value.length >= 2 && ((value[0] === "'" && value.endsWith("'")) || (value[0] === '"' && value.endsWith('"')))) value = value.slice(1, -1)
          else if (value !== null && value.length === 1 && (value === '"' || value === "'")) value = ''
          if (value) value = unescaped(value)
          attrs.push([attr[1]!.toLowerCase(), value])
          p = attr.index + attr[0].length
        }
        const rest = source.slice(p, stop).trim()
        if (rest === '>' || rest === '/>') {
          found.push({ index: i, text: source.slice(i, stop), tag: name, attrs })
          if (rest === '>' && (RAWTEXT.includes(name) || RCDATA.includes(name))) cdata = name
        }
        k = stop
      } else if (source.startsWith('</', i)) {
        if (source.indexOf('>', i + 2) < 0) break
        if (!at(ENDTAG_OPEN, source, i)) {
          if (source[i + 2] === '>') k = i + 3
          else k = source.indexOf('>', i + 2) + 1
        } else {
          const end = at(LOCATETAGEND, source, i + 2)!
          k = end.index + end[0].length
          if (source[k - 1] !== '>') break
          cdata = null
        }
      } else if (source.startsWith('<!--', i)) {
        const abrupt = at(COMMENT_ABRUPT, source, i + 4)
        if (abrupt) k = abrupt.index + abrupt[0].length
        else {
          const close = at(COMMENT_CLOSE, source, i + 4)
          if (!close) break
          k = close.index + close[0].length
        }
      } else if (source.startsWith('<?', i)) {
        const close = source.indexOf('>', i + 2)
        if (close < 0) break
        k = close + 1
      } else if (source.startsWith('<!', i)) {
        const close = source.indexOf('>', source.slice(i, i + 9).toLowerCase() === '<!doctype' ? i + 9 : i + 2)
        if (close < 0) break
        k = close + 1
      } else if (i + 1 < n) {
        k = i + 1
      } else break
      i = k
    } else if (source.startsWith('&#', i)) {
      const match = at(CHARREF, source, i)
      if (match) {
        const k = match.index + match[0].length
        i = source[k - 1] === ';' ? k : k - 1
        continue
      }
      if (at(INCOMPLETE_CHARREF, source, i)) break
      if (i + 3 < n) i += 2
      else break
    } else {
      const match = at(ENTITYREF, source, i)
      if (match) {
        const k = match.index + match[0].length
        i = source[k - 1] === ';' ? k : k - 1
        continue
      }
      if (at(INCOMPLETE, source, i)) break
      if (i + 1 < n) i += 1
      else break
    }
  }
  return found
}

/** The start tag of the root of the fragment of `block` (`_FrameRoot`): its offset and its
 * text; null without one. */
export function frameRoot(source: string, block: string): { index: number; text: string } | null {
  const tags = startTags(source)
  const match = tags.find((tag) => tag.attrs.some(([name, value]) => name === 'data-block' && value === block))
  const first = tags[0]
  let legacy: StartTag | undefined
  if (first && first.tag === 'section') {
    const names = new Set(first.attrs.map(([name]) => name))
    if (!names.has('data-block') && names.has('data-start') && names.has('data-duration')) legacy = first
  }
  const found = match ?? legacy
  return found === undefined ? null : { index: found.index, text: found.text }
}

// An attribute of a parsed start tag, with its spelling and spacing kept.
const FRAME_ATTRIBUTES = /\s+([^\s=/><"']+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/

/** The fragment with the root of `block` at 0 and lasting `seconds` (`_time_frame`): its
 * data-start and data-duration set, every other byte kept. */
export function timeFrame(source: string, block: string, seconds: Num): string {
  const root = frameRoot(source, block)
  if (root === null) return source
  const timing: Record<string, Num> = { 'data-start': 0n, 'data-duration': seconds }
  const tag = sub(FRAME_ATTRIBUTES, root.text, (attr) => {
    const [whole, name, value] = [attr[0], attr[1]!, attr[2]]
    const key = name.toLowerCase()
    if (!Object.hasOwn(timing, key) || value === undefined) return whole
    const quote = value.startsWith('"') || value.startsWith("'") ? value[0]! : ''
    return `${whole.slice(0, whole.length - value.length)}${quote}${g(timing[key]!)}${quote}`
  })
  return source.slice(0, root.index) + tag + source.slice(root.index + root.text.length)
}
