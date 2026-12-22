// The montage model (ReelForge's tests/test_montage.py): a reel cut from the author's own
// footage, with inserts anchored to the spoken words, an opener and word-by-word captions. Its
// copy.json fields and the rules `reelforge check` stops on, through composed and modelOf.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { coverMs, ENGINE_MODELS, firstScene, jsonLoads, ModelsError, modelOf, type PyDict } from '../../src/models/index.ts'
import * as loudness from '../../src/media/loudness.ts'
import { montage, Post } from './montage-post.ts'

async function stop(post: Post): Promise<string> {
  try {
    await post.composed()
  } catch (error) {
    expect(error).toBeInstanceOf(ModelsError)
    return (error as Error).message
  }
  throw new Error('no stop')
}

const inserts = (): Record<string, unknown>[] => montage().inserts as Record<string, unknown>[]

describe('the montage model', () => {
  it('is the engine model of format montage, with no scenes of blocks', async () => {
    expect(ENGINE_MODELS.has('montage')).toBe(true)
    const post = new Post()
    const found = await post.composed()
    const scope = await post.scope()
    expect(modelOf(found, scope).name).toBe('montage')
    expect(modelOf(found, scope).reel(found, scope)).toEqual([])
  })

  it('composes the word times of its opener and inserts', async () => {
    const post = await new Post().composed()
    expect((post.get('opener') as PyDict).get('end')).toBe(1.2)
    expect((post.get('inserts') as PyDict[]).map((insert) => insert.get('start'))).toEqual([2.6, 2.95])
    expect(post.get('cover_at')).toBe(1.3)
    expect((post.get('images') as string[]).map((image) => image.split('/').pop())).toEqual(['lancio.png', 'grafica.png'])
  })

  it('makes only a reel', async () => {
    expect(await stop(new Post(montage({ formats: ['reel', 'carousel'] })))).toContain('write "formats": ["reel"]')
    // Without `formats`, the project's page formats, with a carousel.
    expect(await stop(new Post(montage({ formats: null })))).toContain('a montage makes only a reel')
  })

  it('stops on a missing or malformed cuts.json or words.json', async () => {
    let post = new Post()
    rmSync(join(post.folder, 'cuts.json'))
    expect(await stop(post)).toContain('cuts.json is missing')
    post = new Post()
    post.write('cuts.json', [{ clip: 'take.mov', in: '1' }])
    expect(await stop(post)).toContain('cut 1: `in` is a number of seconds')
    post = new Post()
    rmSync(join(post.folder, 'words.json'))
    expect(await stop(post)).toContain('words.json is missing')
    post = new Post()
    post.write('words.json', [{ word: 'a' }])
    expect(await stop(post)).toContain('word 1 (a) without start and end')
  })

  it('stops on a word ref that matches no word', async () => {
    const changed = inserts()
    changed[1] = { ...changed[1], at: 'Fable' }
    const message = await stop(new Post(montage({ opener: { until: 'Claude#3' }, inserts: changed })))
    expect(message).toContain('opener: the word ref «Claude#3» matches no word of words.json')
    expect(message).toContain('insert 2: the word ref «Fable» matches no word of words.json')
  })

  it('stops on a cut outside its clip', async () => {
    const post = new Post()
    post.write('cuts.json', [
      { clip: 'other.mov', in: 0, out: 1 },
      { clip: 'take.mov', in: 2, out: 2 },
      { clip: 'take.mov', in: 1, out: 9 },
    ])
    const message = await stop(post)
    expect(message).toContain('cut 1 (other.mov): other.mov is not in')
    expect(message).toContain('cut 2 (take.mov): in 2.0 is not before out 2.0')
    expect(message).toContain('cut 3 (take.mov): out 9.0 is past the end of the clip (6.00 s)')
  })

  it('stops on an insert image that is missing', async () => {
    const post = new Post()
    rmSync(join(post.folder, 'grafica.png'))
    expect(await stop(post)).toContain('insert 2: grafica.png is not in')
  })

  it('stops on an insert overlapping another', async () => {
    const changed = inserts()
    changed[0] = { ...changed[0], seconds: 1.0 }
    expect(await stop(new Post(montage({ inserts: changed })))).toContain('insert 2 (at «dice», 2.95 s) starts before insert 1 ends (3.6 s)')
  })

  it('stops on an insert source that is not a fact url', async () => {
    const changed = inserts()
    changed[1] = { ...changed[1], source: 'https://elsewhere.example/' }
    expect(await stop(new Post(montage({ inserts: changed })))).toContain('insert 2: the source https://elsewhere.example/ is not a fact url in facts.json')
  })

  it('checks the fields of an insert', async () => {
    const message = await stop(
      new Post(
        montage({
          inserts: [
            { at: 'dice', seconds: 0, image: 'grafica.png', kind: 'popup' },
            { at: 'basta', seconds: 0.2, image: '../out.png', kind: 'card' },
            { at: 'senti', seconds: 0.2, image: 'grafica.png', kind: 'card', zoom: { x: 2, y: 0.5, scale: 0.5 } },
          ],
        }),
      ),
    )
    expect(message).toContain('insert 1: «seconds» is a number of seconds above 0')
    expect(message).toContain('insert 1: «kind» is panel or card')
    expect(message).toContain('insert 2: «image» is a file of the post folder')
    expect(message).toContain('insert 3: «zoom» is {x, y from 0 to 1, scale from 1}')
  })

  it('checks the caption with the rules of every model', async () => {
    expect(await stop(new Post(montage({ caption: ' ' })))).toContain('the caption is empty')
  })

  it('stops on the missing fields', async () => {
    expect(await stop(new Post(montage({ footage: null, caption: null })))).toBe('copy.json of clip without footage, caption')
  })

  it('takes cover_at as seconds of the cut timeline', async () => {
    expect(await stop(new Post(montage({ cover_at: '1' })))).toContain('«cover_at» is a number of seconds of the cut timeline')
    expect((await new Post(montage({ cover_at: null })).composed()).get('cover_at')).toBe(0n)
  })

  it('puts the cover at cover_at with its first scene', async () => {
    const scope = await new Post().scope()
    expect(coverMs(firstScene(jsonLoads(JSON.stringify(montage({ cover_at: 1.3 }))) as PyDict, scope))).toBe(1300n)
  })

  it('names the montage in the stop, with all its problems', async () => {
    const changed = inserts()
    changed[1] = { ...changed[1], at: 'Fable' }
    const message = await stop(new Post(montage({ caption: ' ', inserts: changed })))
    expect(message.split('\n')[0]).toBe('the montage Claude 5.6 does not work:')
    expect(message.split('\n').length).toBeGreaterThan(2)
  })
})

describe('the level of the engine models', () => {
  it('is -15 LUFS for every model but the montage, at -14', () => {
    const targets = new Map([...ENGINE_MODELS].map(([name, found]) => [name, found.loudness]))
    expect(targets.get('montage')).toBe(-14.0)
    targets.delete('montage')
    expect(new Set(targets.values())).toEqual(new Set([loudness.TARGET]))
  })
})
