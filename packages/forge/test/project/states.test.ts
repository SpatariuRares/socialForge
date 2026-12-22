// ReelForge's tests/test_states.py: the states of a post. Moving a post (approve, mark_published),
// git, commit and push are out of the port: what is left is how the one state folder of a post is
// found, with the StateError messages that both commands raise before moving anything.
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { load, type Config } from '../../src/project/config.ts'
import { StateError, stateOf } from '../../src/project/states.ts'
import { remove, temporary, write } from './helpers-b.ts'

const CF = '00000000001'

/** The texts of a profile post in content/<state>/<cf>/ (tests/examples.py, write_post); without
 * a state directly in `folder`. */
function writePost(folder: string, cf: string, state = ''): void {
  const target = join(folder, state, cf)
  mkdirSync(target, { recursive: true })
  const facts = {
    name: 'Officine Lumen',
    site: 'https://www.lumen.example/',
    research: [{ url: 'https://www.lumen.example/', fact: 'Lampade con 3 sensori' }],
  }
  const copy = {
    hook: 'Lampade che si accendono da sole? Ecco come. 💡',
    emoji: '💡',
    what: 'Officine Lumen fa lampade che si accendono quando entri.',
    slides: [{ kind: 'who' }],
  }
  writeFileSync(join(target, 'facts.json'), JSON.stringify(facts))
  writeFileSync(join(target, 'copy.json'), JSON.stringify(copy))
}

const isDir = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false

describe('NoGitTest', () => {
  let root: string
  let content: string
  let config: Config

  beforeEach(() => {
    // The states of the test project of ReelForge: bozze, approvati, pubblicati.
    root = temporary('states')
    content = join(root, 'content')
    mkdirSync(content)
    write(
      join(root, 'reelforge.toml'),
      [
        '[folders]',
        'content = "content"',
        'renders = "out"',
        'examples = "examples"',
        'brand = "brand"',
        '',
        '[states]',
        'drafts = "bozze"',
        'approved = "approvati"',
        'published = "pubblicati"',
        '',
        '[page]',
        'type = "educational"',
        'language = "it"',
        '',
      ].join('\n'),
    )
    config = load(root)
  })
  afterEach(() => remove(root))

  // approve and mark_published both find the state first: stateOf stands for each of them.
  it('test_a_post_in_two_states_is_an_error_naming_both', () => {
    writePost(content, CF, 'bozze')
    writePost(content, CF, 'approvati')
    expect(() => stateOf(config, CF, content)).toThrow(StateError)
    expect(() => stateOf(config, CF, content)).toThrow(
      new StateError(
        `${CF}: in more than one state (${join(content, 'bozze', CF)}, ${join(content, 'approvati', CF)}): keep a single folder`,
      ),
    )
    expect(isDir(join(content, 'bozze', CF))).toBe(true)
    expect(isDir(join(content, 'approvati', CF))).toBe(true)
  })

  it('test_a_missing_post_or_one_without_state_is_an_error', () => {
    writePost(content, 'prova')
    for (const name of ['prova', CF]) {
      let message = ''
      try {
        stateOf(config, name, content)
      } catch (error) {
        expect(error).toBeInstanceOf(StateError)
        message = (error as Error).message
      }
      expect(message).toMatch(new RegExp(`^${name}: not in any state`))
    }
    expect(isDir(join(content, 'prova'))).toBe(true)
  })
})
