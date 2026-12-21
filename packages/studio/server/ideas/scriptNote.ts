/**
 * A new script note (`tipo: copione`) as the vault writes one by hand: the
 * format's template as it is, its `{{title}}` the idea's title, its empty
 * `## Fonti` item the idea's sources, and a frontmatter that links back to the
 * idea (`idea`), with `formato`, `stato: Copione`, the idea's `fonte` and
 * today's `created` and `updated`. The template's own `tipo` and `updated` are
 * replaced; any other field it has is kept.
 */
import { editNote } from './noteEdit'

export interface ScriptFill {
  title: string
  /** The idea note's path below the link root, without `.md`, as `[[…]]` writes it. */
  idea: string
  format: string
  /** The idea's `fonte`: one source or several, written double quoted as the vault does. */
  sources: string[]
  today: string
}

export function scriptNote(template: string, fill: ScriptFill): string {
  const body = fillSources(template.replaceAll('{{title}}', fill.title), fill.sources)
  const edit = {
    fields: [
      ['tipo', 'copione'],
      ['updated', ''],
      ['idea', `[[${fill.idea}]]`],
      ['formato', fill.format],
      ['stato', 'Copione'],
      ['fonte', fill.sources],
      ['created', fill.today],
      ['updated', fill.today],
    ] satisfies [string, string | string[]][],
  }
  // A template without a frontmatter block gets one.
  return editNote(body, edit) ?? editNote(`---\n---\n${body}`, edit)!
}

/** The first item under `## Fonti`, when it is an empty `-`, written as one item per source. */
function fillSources(markdown: string, sources: string[]): string {
  if (sources.length === 0) return markdown
  return markdown.replace(/^(## Fonti[ \t]*\r?\n(?:[ \t]*\r?\n)*)-[ \t]*$/m, (_, heading: string) => heading + sources.map((source) => `- ${source}`).join('\n'))
}
