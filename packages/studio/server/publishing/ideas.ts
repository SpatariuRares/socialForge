/**
 * The ideas file: a Markdown note (for example an Obsidian note) that gives
 * posts their themes.
 *
 * - Each heading of level 2 or deeper (`## Glossary`) is a theme.
 * - A list item under it that links a post with an Obsidian wikilink,
 *   `[[<post folder>]]` or `[[<post folder>|label]]`, gives that post the
 *   theme. A post listed under several headings has all their themes.
 * - Everything else (the `#` title, prose, list items without a link, links
 *   before the first theme heading) is ignored.
 *
 * Returns the themes of each post, keyed by the linked name.
 */
export function parseIdeas(markdown: string): Map<string, string[]> {
  const themes = new Map<string, string[]>()
  let theme: string | undefined

  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      theme = heading[1].length >= 2 && heading[2] ? heading[2] : undefined
      continue
    }
    if (!theme || !/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) continue

    for (const link of line.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)) {
      const post = link[1].trim()
      const postThemes = themes.get(post) ?? []
      if (!postThemes.includes(theme)) postThemes.push(theme)
      themes.set(post, postThemes)
    }
  }
  return themes
}
