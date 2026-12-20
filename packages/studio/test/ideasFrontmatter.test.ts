import { describe, expect, it } from 'vitest'
import { parseFrontmatter } from '../server/publishing/ideasFrontmatter'

describe('parseFrontmatter', () => {
  it('reads plain, quoted and flow-list values of the YAML block at the top of a note', () => {
    const fields = parseFrontmatter(
      [
        '---',
        'kind: idea',
        'tags: [page, glossary, "money talk"]',
        'post: "seed-round"',
        "title: 'It''s a title: with a colon'",
        'created: 2026-12-01',
        '---',
        '# Body',
        'tags: [ignored]',
      ].join('\n'),
    )

    expect(fields).toEqual({
      kind: 'idea',
      tags: ['page', 'glossary', 'money talk'],
      post: 'seed-round',
      title: "It's a title: with a colon",
      created: '2026-12-01',
    })
  })

  it('reads block lists, and leaves out comments, empty values and nested maps', () => {
    const fields = parseFrontmatter(
      [
        '---',
        '# a comment',
        'themes:',
        '  - Funding',
        '  - "Career tips"',
        'empty:',
        'nested:',
        '  key: value',
        'note: text # trailing comment',
        '---',
      ].join('\r\n'),
    )

    expect(fields).toEqual({ themes: ['Funding', 'Career tips'], note: 'text' })
  })

  it('returns nothing for a note without a frontmatter block or with an unclosed one', () => {
    expect(parseFrontmatter('# Title\ntags: [a]')).toEqual({})
    expect(parseFrontmatter('---\ntags: [a]\n# never closed')).toEqual({})
  })
})
