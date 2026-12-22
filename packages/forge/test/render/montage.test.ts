// The HyperFrames project of a montage reel (ReelForge's tests/test_montage_hyperframes.py): the
// assembled footage as one full-length <video>, the cut voice as its audio, the opener and the
// inserts as brand-styled fragments over it and the captions word by word in the band clear of the
// mouth and of the Instagram interface.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import * as plans from '../../src/compose/plans.ts'
import type { ReelPlan } from '../../src/compose/compose.ts'
import type { Runner } from '../../src/media/run.ts'
import { HyperFrames } from '../../src/render/renderer.ts'
import { Post, VOICE_SECONDS } from '../models/montage-post.ts'

// The band of the captions on the 1920 px canvas: 220 px from the top, 370 px from the bottom.
const TOP = 220
const BOTTOM = 1920 - 370

/** The start tags `<name …>` of `page` with `attribute` in them. */
const tag = (page: string, name: string, attribute: string): string[] => [...page.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))].map((m) => m[0]).filter((found) => found.includes(attribute))

const runner: Runner = async (args) => {
  throw new Error(`no media tool in this test: ${args.join(' ')}`)
}

let post: Post
let plan: ReelPlan
let project: string
let page: string

beforeAll(async () => {
  post = new Post()
  const scope = await post.scope()
  const composed = await post.composed()
  plan = (await plans.of('clip', composed, post.content, [plans.REEL], scope, { cwd: post.root, out: post.out, art: null })).reel!
  project = join(post.out, 'clip/reel')
  mkdirSync(project, { recursive: true })
  await new HyperFrames({ cwd: post.root, runner }).reel(project, composed, plan, { scope, runner, download: null, cwd: post.root })
  page = readFileSync(join(project, 'index.html'), 'utf8')
})

describe('the HyperFrames project of a montage', () => {
  it('has the footage as one full-length video without its own sound', () => {
    const videos = tag(page, 'video', 'src=')
    expect(videos).toHaveLength(1)
    const video = videos[0]!
    expect(video).toContain('src="assets/footage.mp4"')
    expect(video).toContain(`data-start="0" data-duration="${VOICE_SECONDS}"`)
    expect(video).toContain('data-media-start="0"')
    // The cleaned voice of the same cuts is the sound of the reel.
    expect(video).toContain(' muted')
    expect(readFileSync(join(project, 'assets/footage.mp4'), 'utf8')).toBe('mp4')
  })

  it('has the voice as the audio of the reel', () => {
    const audio = tag(page, 'audio', 'id="voiceover"')
    expect(audio).toHaveLength(1)
    expect(audio[0]).toContain('src="assets/voice.wav"')
    expect(audio[0]).toContain(`data-duration="${VOICE_SECONDS}"`)
    expect(tag(page, 'div', 'id="root"')[0]).toContain(`data-duration="${VOICE_SECONDS}"`)
  })

  it('opens with a voice message until its word', () => {
    const opener = tag(page, 'section', 'data-block="montage-opener"')
    expect(opener).toHaveLength(1)
    expect(opener[0]).toContain('data-start="0" data-duration="1.2"')
    expect([...page.matchAll(/class="bar"/g)]).toHaveLength(32)
    expect(page).toContain('<div class="brand">')
  })

  it('shows each insert with its image from its word', () => {
    const panel = tag(page, 'section', 'data-block="montage-panel"')
    const card = tag(page, 'section', 'data-block="montage-card"')
    expect(panel).toHaveLength(1)
    expect(card).toHaveLength(1)
    expect(panel[0]).toContain('data-start="2.6" data-duration="0.3"')
    expect(panel[0]).toContain('data-zoom="1.45" data-zoom-x="0.4" data-zoom-y="0.2"')
    expect(card[0]).toContain('data-start="2.95" data-duration="0.5"')
    expect(page).toContain('src="assets/illustrations/lancio.png"')
    expect(page).toContain('src="assets/illustrations/grafica.png"')
    expect(existsSync(join(project, 'assets/illustrations/lancio.png'))).toBe(true)
    expect(page).toContain('>anthropic.com<')
  })

  it('goes word by word in the captions, with their times', () => {
    expect(tag(page, 'div', 'class="caption clip"')).toHaveLength(plan.captions!.length)
    const words = [...page.matchAll(/<span class="caption-word" data-at="([\d.]+)" data-on="0">([^<]*)<\/span>/g)].map((m) => [Number(m[1]), m[2]])
    expect(words.slice(0, 4)).toEqual([
      [0.1, 'Oh,'],
      [0.4, 'senti'],
      [0.75, 'qua:'],
      [1.2, 'Claude'],
    ])
  })

  it('keeps the captions in the band', () => {
    const style = /&\.caption \{([^}]*)\}/.exec(page)![1]!
    const top = Number(/top: (\d+)px/.exec(style)![1])
    const height = Number(/height: (\d+)px/.exec(style)![1])
    expect(top).toBeGreaterThanOrEqual(TOP)
    expect(top + height).toBeLessThanOrEqual(BOTTOM)
    // Near the upper third, away from the mouth.
    expect(top + height).toBeLessThan(1920 / 3)
  })
})
