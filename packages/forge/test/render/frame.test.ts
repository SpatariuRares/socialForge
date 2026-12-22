/**
 * The root of a block's fragment, found as Python's html.parser finds it (ReelForge's _FrameRoot):
 * comments, scripts, character references and odd attributes before it; only that start tag is
 * retimed, its spelling kept.
 */

import { describe, expect, it } from 'vitest'
import { frameRoot, startTags, timeFrame } from '../../src/render/frame.ts'

describe('timeFrame', () => {
  it('retimes the root of the block, keeping the quotes and the rest', () => {
    const source = `<section class="slide" data-block="image" data-start='3' data-duration=1 data-x="y">\n  <p data-start="9">x</p>\n</section>\n`
    expect(timeFrame(source, 'image', 7.5)).toBe(`<section class="slide" data-block="image" data-start='0' data-duration=7.5 data-x="y">\n  <p data-start="9">x</p>\n</section>\n`)
  })

  it('skips what html.parser skips before the root', () => {
    const source = '<!-- <div data-block="image" data-start="1"> -->\n<script>let a = "<div data-block=\'image\'>"</script>&amp;&#38;\n<div DATA-BLOCK="image" Data-Start="2" data-duration="4">'
    const found = frameRoot(source, 'image')!
    expect(source.slice(found.index, found.index + found.text.length)).toBe('<div DATA-BLOCK="image" Data-Start="2" data-duration="4">')
    expect(timeFrame(source, 'image', 6n)).toBe(source.replace('Data-Start="2" data-duration="4"', 'Data-Start="0" data-duration="6"'))
  })

  it('unescapes attribute values as html.parser does', () => {
    expect(frameRoot('<div data-block="a&amp;b">', 'a&b')).not.toBeNull()
    expect(startTags('<a href=x title>')[0]!.attrs).toEqual([['href', 'x'], ['title', null]])
  })

  it('takes a legacy root only as the first element', () => {
    const legacy = '<section data-start="1" data-duration="2"><b></b></section>'
    expect(timeFrame(legacy, 'image', 5)).toBe('<section data-start="0" data-duration="5"><b></b></section>')
    const nested = '<div></div><section data-start="1" data-duration="2"></section>'
    expect(timeFrame(nested, 'image', 5)).toBe(nested)
  })

  it('leaves a fragment without a root as it is', () => {
    expect(timeFrame('<p>nothing</p>', 'image', 5)).toBe('<p>nothing</p>')
    // An unfinished tag: html.parser waits for more input and never reports it.
    expect(timeFrame('<div data-block="image" data-start="1"', 'image', 5)).toBe('<div data-block="image" data-start="1"')
  })
})
