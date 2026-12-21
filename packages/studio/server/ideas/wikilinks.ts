/**
 * Rewrites the wikilinks of a note that point at moved notes, as Obsidian
 * does when a note is renamed: `[[path]]`, `[[path|alias]]`, `[[path\|alias]]`
 * (a link in a table), `[[path#heading]]`, `![[path]]`, with or without `.md`.
 * The alias, the heading and every other byte are kept; only the link's
 * target changes. Links in fenced code blocks and inline code are not links,
 * so they are left as written. Used by the vault writer only.
 *
 * A target resolves to a note as Obsidian resolves it, ignoring case:
 *
 * - the note's full path below the link root (`Spati/Idee/Modelli/Idea - X`),
 *   rewritten to the new full path;
 * - its name alone (`Idea - X`, Obsidian's shortest form), only when no other
 *   note has that name: rewritten to the new name when it is still unique
 *   after the change, else to the new full path;
 * - the end of its path (`Modelli/Idea - X`), only when no other note's path
 *   ends that way: rewritten to the new full path;
 * - without a vault root (`tails`), a path that ends with the note's path
 *   below the ideas folder (`Spati/Idee/Modelli/Idea - X`, a full vault
 *   path): only that end is rewritten, what comes before it is kept.
 */

/** A note moved from one path to another, both below the link root, `/`-separated, with `.md`. */
export interface LinkMove {
  from: string
  to: string
}

export interface LinkContext {
  /** Every note below the link root before the change. */
  before: string[]
  /** Every note below the link root after it. */
  after: string[]
  /** The link root is the ideas folder, not the vault: a link may carry a vault path before the note's path. */
  tails: boolean
}

/** The note with every link to a moved note pointing at its new path; the same string when none does. */
export function rewriteLinks(markdown: string, moves: LinkMove[], context: LinkContext): string {
  if (moves.length === 0) return markdown
  const resolve = resolver(moves, context)
  let fenced: string | undefined
  return markdown
    .split(/(?<=\n)/)
    .map((line) => {
      const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
      if (fence && (fenced === undefined || (fence[0] === fenced[0] && fence.length >= fenced.length))) {
        fenced = fenced === undefined ? fence : undefined
        return line
      }
      if (fenced !== undefined) return line
      // Inline code spans are kept as they are; only the text between them holds links.
      return line
        .split(/(`+[^`]*?`+)/)
        .map((part, index) => (index % 2 === 1 ? part : part.replace(/\[\[([^[\]\n]+?)\]\]/g, (link, inner: string) => relinked(link, inner, resolve))))
        .join('')
    })
    .join('')
}

function relinked(link: string, inner: string, resolve: (target: string) => string | undefined): string {
  const hash = inner.indexOf('#')
  const pipe = inner.indexOf('|')
  let end = [hash, pipe].filter((index) => index >= 0).reduce((a, b) => Math.min(a, b), inner.length)
  if (end === pipe && inner[pipe - 1] === '\\') end = pipe - 1
  const target = inner.slice(0, end)
  if (target.trim() === '') return link
  const moved = resolve(target)
  return moved === undefined ? link : `[[${moved}${inner.slice(end)}]]`
}

const withoutMd = (path: string) => path.replace(/\.md$/i, '')
const key = (path: string) => withoutMd(path.normalize('NFC').toLowerCase())
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The new target of a link's target, or undefined when it points at no moved note. */
function resolver(moves: LinkMove[], { before, after, tails }: LinkContext) {
  const named = (paths: string[], name: string) => paths.filter((path) => key(nameOf(path)) === name).length
  const ending = (paths: string[], end: string) => paths.filter((path) => key(path) === end || key(path).endsWith('/' + end)).length
  return (target: string): string | undefined => {
    const md = /\.md$/i.test(target) ? target.slice(-3) : ''
    const wanted = key(target)
    for (const { from, to } of moves) {
      const old = key(from)
      const full = withoutMd(to) + md
      if (!wanted.includes('/')) {
        if (wanted !== key(nameOf(from)) || named(before, wanted) !== 1) continue
        return named(after, key(nameOf(to))) === 1 ? withoutMd(nameOf(to)) + md : full
      }
      if (wanted === old) return full
      if (tails && wanted.endsWith('/' + old)) {
        const plain = withoutMd(target)
        return plain.slice(0, plain.length - withoutMd(from).length) + full
      }
      if (old.endsWith('/' + wanted) && ending(before, wanted) === 1) return full
    }
    return undefined
  }
}
