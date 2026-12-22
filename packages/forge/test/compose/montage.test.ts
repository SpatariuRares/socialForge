// The Scene Plan of a montage (ReelForge's tests/test_montage_plan.py, plans.of): the assembled
// footage under the whole reel, the cut voice as its Voiceover, the opener and the inserts over it
// and the caption groups, all on the cut timeline; renderer-neutral, with the cover at `cover_at`
// and the montage's level.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as plans from '../../src/compose/plans.ts'
import type { ReelPlan } from '../../src/compose/compose.ts'
import * as handoff from '../../src/content/handoff.ts'
import { coverMs, ModelsError, type PyDict } from '../../src/models/index.ts'
import { Post, VOICE_SECONDS } from '../models/montage-post.ts'

async function planned(post: Post): Promise<plans.PostPlans> {
  const scope = await post.scope()
  return plans.of('clip', await post.composed(), post.content, [plans.REEL], scope, { cwd: post.root, out: post.out, art: null })
}

const reelOf = async (post: Post): Promise<ReelPlan> => (await planned(post)).reel!

describe('the Scene Plan of a montage', () => {
  it('runs the footage under the whole reel with the voice', async () => {
    const post = new Post()
    const reel = await reelOf(post)
    expect(reel.scenes).toEqual([])
    expect(reel.cuts).toEqual([])
    expect(reel.music).toBeNull()
    expect(reel.seconds).toBe(VOICE_SECONDS)
    expect(reel.footage).toEqual({ src: post.assembled, seconds: VOICE_SECONDS, audio: false })
    expect([reel.voiceover!.src, reel.voiceover!.seconds]).toEqual([join(post.folder, 'voices/voice.wav'), 4.0])
    expect(reel.loudness).toBe(-14.0)
    expect(reel.cover).toBe(1.3)
  })

  it('puts the opener and the inserts at their words', async () => {
    const reel = await reelOf(new Post())
    expect(reel.overlays!.map((o) => [o.kind, o.start, o.seconds])).toEqual([
      ['opener', 0, 1.2],
      ['panel', 2.6, 0.3],
      ['card', 2.95, 0.5],
    ])
    expect((reel.overlays![0]!.fields.get('levels') as number[]).length).toBe(32)
    const fields = (overlay: PyDict): unknown => Object.fromEntries([...overlay].map(([k, v]) => [k, v instanceof Map ? Object.fromEntries(v) : v]))
    expect(fields(reel.overlays![1]!.fields)).toEqual({ image: 'lancio.png', zoom: { x: 0.4, y: 0.2, scale: 1.45 }, site: 'anthropic.com' })
    expect(fields(reel.overlays![2]!.fields)).toEqual({ image: 'grafica.png' })
  })

  it('groups the words of the captions', async () => {
    const reel = await reelOf(new Post())
    expect(reel.captions!.map((group) => group.words.map((w) => w.text).join(' '))).toEqual(['Oh,', 'senti qua:', 'Claude 5.6 è', 'uscito,', 'e Claude dice', 'basta.'])
    expect(reel.captions!.at(-1)!.end).toBe(VOICE_SECONDS)
  })

  it('writes timings.json from words.json', async () => {
    const post = new Post()
    const spoken = (await planned(post)).voiceover!
    expect(spoken.starts).toEqual([0.0])
    const timings = JSON.parse(readFileSync(join(post.folder, 'voices/timings.json'), 'utf8'))
    expect(timings).toHaveLength(1)
    expect(timings[0].words[3]).toEqual({ word: 'Claude', start: 1.2, end: 1.5 })
  })

  it('stages the insert images as its sources', async () => {
    const post = new Post()
    const reel = await reelOf(post)
    expect(reel.sources!.illustrations).toEqual([join(post.folder, 'shots/lancio.png'), join(post.folder, 'grafica.png')])
  })

  it('says to assemble the footage when it is missing', async () => {
    const post = new Post()
    rmSync(post.assembled)
    await expect(planned(post)).rejects.toThrow(new ModelsError(`clip: ${post.assembled} is missing: run \`reelforge montage assemble clip\` first`))
  })

  it('puts the cover of the handoff at cover_at', async () => {
    const post = new Post()
    const target = join(post.out, 'clip')
    writeFileSync(join(target, 'reel.mp4'), 'mp4')
    const built = handoff.build('clip', await post.composed(), post.content, target, await post.scope(), { formats: ['reel'] })
    expect((built.get('reel') as PyDict).get('cover_ms')).toBe(1300n)
    expect(coverMs(1.3 + 0.25 + 0.05)).toBe(1300n)
    expect(existsSync(target)).toBe(true)
  })
})

describe('the new parts of the reel Scene Plan', () => {
  it('carry no HyperFrames: no track, no element id', async () => {
    const reel = await reelOf(new Post())
    const keys = [reel.footage!, ...reel.overlays!, ...reel.captions!, ...reel.captions![0]!.words].flatMap((part) => Object.keys(part))
    expect(keys.filter((key) => ['track', 'trackIndex', 'hfId'].includes(key))).toEqual([])
  })

})
