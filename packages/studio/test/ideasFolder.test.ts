import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readIdeas } from '../server/publishing/ideasFolder'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'studio-ideas-folder-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function note(path: string, frontmatter: string[], body = '# Note') {
  await mkdir(join(dir, path, '..'), { recursive: true })
  await writeFile(join(dir, path), ['---', ...frontmatter, '---', body].join('\n'))
}

describe('readIdeas on a folder of notes', () => {
  it('gives the post a note links the themes of its frontmatter', async () => {
    await note('Carousels/Seed round.md', ['themes: [glossary, "#funding"]', 'reelforge: "seed-round"'])
    await note('Reels/Drafts/Runway.md', ['themes:', '  - Funding', 'post: "[[2026-12-22-runway|Runway]]"'])
    await note('Reels/Hiring.md', ['temi: [Career tips]', 'posts: [hiring, "[[Archive/apply-without-an-ad]]"]'])

    const themes = await readIdeas(dir)

    expect(themes).toEqual(
      new Map([
        ['seed-round', ['glossary', 'funding']],
        ['2026-12-22-runway', ['Funding']],
        ['hiring', ['Career tips']],
        ['apply-without-an-ad', ['Career tips']],
      ]),
    )
  })

  it('merges the themes of several notes that link the same post, once each', async () => {
    await note('Idea.md', ['temi: [glossary]', 'reelforge: seed-round'])
    await note('Script.md', ['temi: [glossary, funding]', 'reelforge: seed-round'])

    expect((await readIdeas(dir)).get('seed-round')?.sort()).toEqual(['funding', 'glossary'])
  })

  it('leaves out ignored themes, notes without a post link, hidden folders and other files', async () => {
    await note('Idea.md', ['temi: [page, Idea, glossary]', 'reelforge: seed-round'])
    await note('Unlinked.md', ['temi: [funding]'])
    await note('.obsidian/Template.md', ['temi: [funding]', 'reelforge: runway'])
    await writeFile(join(dir, 'notes.txt'), '---\ntemi: [funding]\nreelforge: runway\n---\n')

    const themes = await readIdeas(dir, { ignore: ['page', 'idea'] })

    expect(themes).toEqual(new Map([['seed-round', ['glossary']]]))
  })

  it('takes themes only from the dedicated fields: tags describe the note, not its subject', async () => {
    await note('Seed.md', ['tags: [idea, carousel, funding]', 'temi: [glossary]', 'reelforge: seed-round'])
    await note('Runway.md', ['tags: funding, money', 'reelforge: runway'])

    expect(await readIdeas(dir)).toEqual(new Map([['seed-round', ['glossary']]]))
  })

  it('still reads a single ideas file in the heading format', async () => {
    const file = join(dir, 'Ideas.md')
    await writeFile(file, ['## Glossary', '- [[seed-round]]', '## Page', '- [[seed-round]]'].join('\n'))

    expect(await readIdeas(file, { ignore: ['page'] })).toEqual(new Map([['seed-round', ['Glossary']]]))
  })
})
