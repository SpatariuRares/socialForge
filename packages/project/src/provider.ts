/**
 * `provider`: the Provider of each kind of work of the project, from reelforge.toml, and the ones
 * the Engine knows (ReelForge's provider.py).
 *
 * `provider set <kind> <name>` changes the Provider of a kind in [providers]: it changes the line
 * of that kind or adds it (and adds the [providers] table when the file has none), and leaves the
 * rest of the file byte-identical, comments included: a line edit, never a TOML re-dump. The new
 * text is read the way reelforge.toml is read before it is written: on any stop the file is
 * unchanged.
 *
 * When providers.images is a list of Image Providers, `set images <name>` makes `name` the
 * default: it moves to the front of the list, the others keep their order, and one not in the
 * list is added in front. The list is rewritten on one line.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { ConfigError, load, parse, parsedTables, PROVIDERS, providerProblem } from './config.ts'
import { equal, isDict, isList, str, type Py, type PyDict } from './py.ts'
import { described, requiredSettings, schema, settingProblems, voiceFileSection } from './registry.ts'

export const USAGE = 'usage: forge-project provider [set <kind> <name>]'
/** What a new Provider of a kind needs outside reelforge.toml, by kind. */
const REMINDERS: Record<string, (name: string) => string> = { speech: voiceFileSection }

/** One line per kind: its Provider in the project and the ones the engine knows. */
export function overview(cwd: string): string {
  const project = load(cwd)
  const current = new Map(project.providers)
  current.set('images', project.image_providers.join(', '))
  const kinds = Math.max(...Object.keys(PROVIDERS).map(width))
  const names = Math.max(...[...current.values()].map(width))
  return Object.entries(PROVIDERS)
    .map(([kind, known]) => `${pad(kind, kinds)}  ${pad(current.get(kind)!, names)}  (known: ${known.join(', ')})`)
    .join('\n')
}

/** len() of a str: its code points. */
const width = (text: string): number => [...text].length
const pad = (text: string, size: number): string => text + ' '.repeat(Math.max(0, size - width(text)))

/** Makes `name` the Provider of `kind` in `file`; the lines that say what changed. */
export function setProvider(file: string, kind: string, name: string): string {
  const problem = providerProblem(kind, name)
  if (problem) throw new ConfigError(`${file}: ${problem}`)
  // As bytes are written, line ends included: only the changed line differs.
  const before = readFileSync(file, 'utf8')
  const data = parsedTables(file, before)
  if (data.has('providers') && search(TABLE, before, 0) === null) {
    throw new ConfigError(
      `${file}: providers is not written as a [providers] table: edit it by hand, or write it as a [providers] table; nothing changed`,
    )
  }
  const table = data.has('providers') ? data.get('providers') : new Map()
  const written: Py | undefined = (table as PyDict).get(kind)
  let value: string | Py[] = name
  let then = ''
  if (isList(written)) {
    value = [name, ...written.filter((other) => !equal(other, name))]
    then = value.length > 1 ? `, then ${value.slice(1).map(str).join(', ')}` : ''
    if (equal(written, value)) return `${file}: providers.${kind} is already «${name}»${then}: nothing changed`
  } else if (equal(written, name)) {
    return `${file}: providers.${kind} is already «${name}»: nothing changed`
  }
  const missing = missingSettings(data, kind, name)
  if (missing) {
    throw new ConfigError(`${file}: providers.${kind} «${name}» needs its settings in [${kind}.${name}]: add ${missing}, then run again; nothing changed`)
  }
  const after = withProvider(before, kind, value)
  try {
    parse(file, after)
  } catch (error) {
    if (error instanceof ConfigError) throw new ConfigError(`${error.message} (with providers.${kind} = «${name}»; nothing changed)`)
    throw error
  }
  writeFileSync(file, after, 'utf8')
  let report = `${file}: providers.${kind} is now «${name}»${then}`
  const remind = REMINDERS[kind]
  if (remind) report += `\n${remind(name)}`
  return report
}

/** What the project lacks of the settings the Provider `name` of `kind` needs; null if it lacks
 * none or its adapter declares none. */
export function missingSettings(data: PyDict, kind: string, name: string): string | null {
  const settings = schema(kind, name)
  if (settings === null) return null
  const table = data.get(kind)
  const section = isDict(table) ? table.get(name) : undefined
  const [absent, wrong] = settingProblems(settings, isDict(section) ? section : new Map())
  const lacking = requiredSettings(settings).filter((key) => absent.includes(key) || wrong.includes(key))
  if (lacking.length === 0) return null
  return isDict(section) ? described(lacking) : `the table with ${described(lacking)}`
}

// Python's re.M: «^» after a line end or at the start, «$» before a «\n» or at the end.
const BOL = '(?<![^\\n])'
const EOL = '(?=\\n|$)'
/** The header of the [providers] table, and the header of any table: where the table ends. */
const TABLE = new RegExp(`${BOL}[ \\t]*\\[[ \\t]*providers[ \\t]*\\][ \\t]*(#[^\\r\\n]*)?(?=\\r?${EOL})`, 'g')
const HEADER = new RegExp(`${BOL}[ \\t]*\\[`, 'g')
/** A line with a key and its value, not a comment nor a blank line. Python's \s is wider than
 * the ASCII spaces: the Unicode spaces count too. */
const ENTRY = new RegExp(`${BOL}[ \\t]*[^\\s\\x1c-\\x1f\\x85#][^\\r\\n]*`, 'gu')

/** pattern.search(text, pos, endpos), with its groups' positions. */
function search(pattern: RegExp, text: string, pos: number, end = text.length): RegExpExecArray | null {
  const regex = new RegExp(pattern.source, pattern.flags.includes('d') ? pattern.flags : pattern.flags + 'd')
  regex.lastIndex = pos
  return regex.exec(text.slice(0, end))
}

function finditer(pattern: RegExp, text: string, pos: number, end: number): RegExpExecArray[] {
  const regex = new RegExp(pattern.source, pattern.flags)
  regex.lastIndex = pos
  const slice = text.slice(0, end)
  const found: RegExpExecArray[] = []
  for (let match = regex.exec(slice); match; match = regex.exec(slice)) {
    found.push(match)
    if (match[0] === '') regex.lastIndex++
  }
  return found
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

/** `text` with `value`, a name or a list of names, as the value of `kind` in its [providers]
 * table: the value on the line of the kind replaced (a list on one line); without it, a line
 * after the last one of the table; without the table, the table at the end. */
export function withProvider(text: string, kind: string, value: string | Py[]): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const names = typeof value === 'string' ? [value] : value
  const quoted = names.map((name) => `"${str(name)}"`).join(', ')
  const written = typeof value === 'string' ? quoted : `[${quoted}]`
  const line = `${kind} = ${written}`
  const table = search(TABLE, text, 0)
  if (table === null) return insertLines(text, text.length, `${eol}[providers]${eol}${line}`, eol)
  const tableEnd = table.index + table[0].length
  const following = search(HEADER, text, tableEnd)
  const end = following ? following.index : text.length
  const key = new RegExp(
    `${BOL}[ \\t]*["']?${escape(kind)}["']?[ \\t]*=[ \\t]*("[^"\\n]*"|'[^'\\n]*'|\\[[^\\]]*\\])`,
    'gd',
  )
  const found = search(key, text, tableEnd, end)
  if (found) {
    const [start, stop] = found.indices![1]!
    return text.slice(0, start) + written + text.slice(stop)
  }
  const entries = finditer(ENTRY, text, tableEnd, end)
  const last = entries[entries.length - 1]
  return insertLines(text, last ? last.index + last[0].length : tableEnd, line, eol)
}

/** `text` with `lines` on their own lines after the line that ends at `at`, with the line end
 * `eol` of the file. */
function insertLines(text: string, at: number, lines: string, eol: string): string {
  let rest = text.slice(at)
  const head = text.slice(0, at) + (rest.startsWith(eol) ? eol : '')
  if (rest.startsWith(eol)) rest = rest.slice(eol.length)
  return head + (head.endsWith('\n') || !head ? '' : eol) + lines + eol + rest
}
