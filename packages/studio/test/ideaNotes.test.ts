import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readIdeasSource } from '../server/publishing/ideaNotes'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'studio-idea-notes-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function note(path: string, lines: string[]) {
  await mkdir(join(dir, path, '..'), { recursive: true })
  await writeFile(join(dir, path), lines.join('\n'))
}

describe('readIdeasSource', () => {
  it('gives each idea its section, stage, title and fields', async () => {
    await note('Modelli/Idea - Seed round.md', [
      '---',
      'tipo: idea',
      'stato: Idea',
      'formato_proposto: carosello',
      'fonte: "https://example.com/seed"',
      'temi: [funding]',
      '---',
      '# Seed round',
    ])
    await note('Sicurezza/Bozza - Phishing kits.md', ['---', 'tipo: idea', 'stato: Bozza', '---', 'Body'])

    const source = await readIdeasSource(dir)

    expect(source.ideas).toEqual([
      {
        path: 'Modelli/Idea - Seed round.md',
        section: 'Modelli',
        stage: 'Idea',
        title: 'Seed round',
        fields: { tipo: 'idea', stato: 'Idea', formato_proposto: 'carosello', fonte: 'https://example.com/seed', temi: ['funding'] },
      },
      {
        path: 'Sicurezza/Bozza - Phishing kits.md',
        section: 'Sicurezza',
        stage: 'Bozza',
        title: 'Phishing kits',
        fields: { tipo: 'idea', stato: 'Bozza' },
      },
    ])
    expect(source.problems).toEqual([])
  })

  it('tells script notes apart from ideas and leaves other notes out of both', async () => {
    await note('Modelli/Idea - Seed round.md', ['---', 'tipo: idea', 'stato: Copione', '---'])
    await note('Copioni/Carosello - Copione - Seed round.md', ['---', 'tipo: copione', 'reelforge: seed-round', '---'])
    await note('Indice.md', ['---', 'tipo: indice', '---', '```dataview', '```'])

    const source = await readIdeasSource(dir)

    expect(source.ideas.map((idea) => idea.path)).toEqual(['Modelli/Idea - Seed round.md'])
    expect(source.scripts.map((script) => [script.path, script.title])).toEqual([
      ['Copioni/Carosello - Copione - Seed round.md', 'Carosello - Copione - Seed round'],
    ])
    expect(source.notes.map((n) => n.path)).toEqual([
      'Copioni/Carosello - Copione - Seed round.md',
      'Indice.md',
      'Modelli/Idea - Seed round.md',
    ])
  })

  it('reads priorita without the accent as priorità', async () => {
    await note('Modelli/Idea - Old note.md', ['---', 'tipo: idea', 'stato: Idea', 'priorita: subito', '---'])
    await note('Modelli/Idea - New note.md', ['---', 'tipo: idea', 'stato: Idea', 'priorità: subito', '---'])

    const source = await readIdeasSource(dir)

    expect(source.ideas.map((idea) => idea.fields)).toEqual([
      { tipo: 'idea', stato: 'Idea', 'priorità': 'subito' },
      { tipo: 'idea', stato: 'Idea', 'priorità': 'subito' },
    ])
  })

  it('lists the idea notes it cannot read, with the reason', async () => {
    await note('Modelli/Idea - Unclosed.md', ['---', 'tipo: idea', 'stato: Idea', '# no closing line'])
    await note('Modelli/Idea - Typo.md', ['---', 'tipo: idea', 'stato: Ideona', '---'])
    await note('Modelli/Idea - No stage.md', ['---', 'tipo: idea', '---'])
    await note('Modelli/Idea - Fine.md', ['---', 'tipo: idea', 'stato: In attesa di novità', 'riprendere_se: new model', '---'])

    const source = await readIdeasSource(dir)

    expect(source.ideas.map((idea) => [idea.title, idea.stage])).toEqual([['Fine', 'In attesa di novità']])
    expect(source.problems).toEqual([
      { path: 'Modelli/Idea - No stage.md', reason: 'no stage: the frontmatter has no "stato"' },
      { path: 'Modelli/Idea - Typo.md', reason: 'unknown stage "Ideona"' },
      { path: 'Modelli/Idea - Unclosed.md', reason: 'the frontmatter is not closed by a "---" line' },
    ])
  })

  it('leaves out hidden folders and files that are not Markdown', async () => {
    await note('.obsidian/Idea - Template.md', ['---', 'tipo: idea', 'stato: Idea', '---'])
    await writeFile(join(dir, 'notes.txt'), '---\ntipo: idea\nstato: Idea\n---\n')
    await note('Idea - Unfiled.md', ['---', 'tipo: idea', 'stato: Idea', '---'])

    const source = await readIdeasSource(dir)

    expect(source.ideas.map((idea) => [idea.path, idea.section])).toEqual([['Idea - Unfiled.md', undefined]])
  })
})
