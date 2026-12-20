import { describe, expect, it } from 'vitest'
import { parseIdeas } from '../server/publishing/ideas'

describe('parseIdeas', () => {
  it('gives each linked post the theme of the heading it sits under', () => {
    const themes = parseIdeas(
      [
        '# Ideas',
        '',
        '## Glossary',
        '- [[mvp-pivot-fit]] three words of startup slang',
        '- burn rate, runway: not made yet',
        '',
        '## Career tips',
        '1. [[apply-without-an-ad|Apply without an ad]]',
      ].join('\n'),
    )

    expect(themes).toEqual(
      new Map([
        ['mvp-pivot-fit', ['Glossary']],
        ['apply-without-an-ad', ['Career tips']],
      ]),
    )
  })

  it('gives a post listed under several headings all of their themes, once each', () => {
    const themes = parseIdeas(
      ['## Glossary', '- [[seed-round]]', '- [[seed-round]]', '### Funding', '* [[seed-round]] again'].join('\n'),
    )

    expect(themes.get('seed-round')).toEqual(['Glossary', 'Funding'])
  })

  it('gives no theme to posts linked before the first theme heading or outside a list item', () => {
    const themes = parseIdeas(['# Ideas', '- [[intro-post]]', '## Glossary', 'See [[seed-round]] in prose.'].join('\n'))

    expect(themes.size).toBe(0)
  })
})
