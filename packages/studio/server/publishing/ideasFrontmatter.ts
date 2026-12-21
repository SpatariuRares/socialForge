/** A frontmatter value: a scalar, kept as text, or a list of them. */
export type FrontmatterValue = string | string[]

/**
 * Reads the YAML frontmatter of a Markdown note: the block between a first
 * line `---` and the next `---`. Only the subset notes use is read:
 *
 * - `key: value`, plain, `"double"` or `'single'` quoted, as text;
 * - flow lists, `key: [a, "b c"]`;
 * - block lists, `key:` followed by `  - item` lines.
 *
 * Comments, empty values and nested maps are left out. A note without a
 * frontmatter block, or with an unclosed one, has no fields.
 */
export function parseFrontmatter(markdown: string): Record<string, FrontmatterValue> {
  const lines = markdown.split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return {}
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
  if (end < 0) return {}

  const fields: Record<string, FrontmatterValue> = {}
  let listKey: string | undefined
  for (const line of lines.slice(1, end)) {
    const item = /^\s+-\s+(.*)$/.exec(line)
    if (item && listKey) {
      const value = scalar(item[1])
      if (value) ((fields[listKey] ??= []) as string[]).push(value)
      continue
    }
    listKey = undefined
    const field = /^([^\s#:][^:]*):(?:\s+(.*))?$/.exec(line)
    if (!field) continue
    const key = field[1].trim()
    const raw = field[2]?.trim() ?? ''
    if (raw === '') {
      listKey = key
    } else if (raw.startsWith('[') && raw.endsWith(']')) {
      fields[key] = flowItems(raw.slice(1, -1)).map(scalar).filter((value) => value !== '')
    } else {
      const value = scalar(raw)
      if (value) fields[key] = value
    }
  }
  return fields
}

/** Whether the note opens a frontmatter block (a first line `---`) that no later `---` line closes. */
export function hasUnclosedFrontmatter(markdown: string): boolean {
  const lines = markdown.split(/\r?\n/)
  return lines[0]?.trim() === '---' && !lines.some((line, index) => index > 0 && line.trim() === '---')
}

/** The items of a flow list, split on commas outside quotes. */
function flowItems(inner: string): string[] {
  const items: string[] = []
  let current = ''
  let quote: string | undefined
  for (const char of inner) {
    if (quote) {
      if (char === quote) quote = undefined
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === ',') {
      items.push(current)
      current = ''
      continue
    }
    current += char
  }
  items.push(current)
  return items
}

/** A scalar's text: quotes removed, or a trailing ` # comment` dropped. */
function scalar(raw: string): string {
  const text = raw.trim()
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'")
  return text.replace(/\s+#.*$/, '').trim()
}
