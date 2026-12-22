// ReelForge's tests/test_facts.py: the facts of a post. Writing facts.json, running the source of
// a post type and checking the facts are out of the port: what is left is the safe post
// identifier that is checked before the source runs.
import { describe, expect, it } from 'vitest'
import { postIdProblem } from '../../src/project/facts.ts'

describe('FactsTest', () => {
  it('test_an_id_unsafe_as_a_folder_name_is_refused_before_running_the_source', () => {
    for (const postId of ['', '.', '..', '../fuori', 'a/b', 'a\\b', '-x', '.nascosta', 'a b']) {
      expect(postIdProblem(postId), postId).toContain('folder name')
    }
    // A tax code is not a rule of the engine: any slug will do.
    expect(postIdProblem('Officine_Lumen.2')).toBeNull()
  })
})
