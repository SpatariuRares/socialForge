// The publishing options of a queue item (alt text, collaborators, location,
// reel cover and share to feed) reach the Graph API call Meta documents for each:
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
// Against a simulated Graph API (test/instagram.ts): no request reaches Meta.
import { describe, expect, it } from 'vitest'

import invalidOptions from '../../../contracts/queue/examples/invalid/manifest-invalid-options.json'
import manifest from '../../../contracts/queue/examples/valid/manifest.json'
import withOptions from '../../../contracts/queue/examples/valid/manifest-options.json'
import { simulatedInstagram } from './instagram'
import { memoryBucket, runCron } from './support'

const [REEL, CAROUSEL, IMAGE] = withOptions.items
const NOW = '2027-01-14T10:00:00Z'
const REPORT = 'reports/2027-01-14T10:00:00.000Z.json'

const queue = (...items: unknown[]) => ({ version: 1, items })

async function created(item: unknown) {
  const store = memoryBucket({ 'manifest.json': queue(item) })
  const instagram = simulatedInstagram()
  await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })
  return { created: instagram.created(), store }
}

describe('the options of an image post', () => {
  it('send its alt text on the image container', async () => {
    const { created: calls } = await created(IMAGE)

    expect(calls).toEqual([
      { image_url: IMAGE!.files[0], caption: IMAGE!.caption, alt_text: 'The last ferry leaving the pier at dusk.' },
    ])
  })

  it('send collaborators and location on the image container', async () => {
    const item = { ...IMAGE!, options: { collaborators: ['harbour.bakers'], location_id: '110123456789012' } }

    const { created: calls } = await created(item)

    expect(calls).toEqual([
      { image_url: IMAGE!.files[0], caption: IMAGE!.caption, collaborators: '["harbour.bakers"]', location_id: '110123456789012' },
    ])
  })
})

describe('the options of a carousel', () => {
  it('send each alt text on its image child, collaborators and location on the parent', async () => {
    const { created: calls, store } = await created(CAROUSEL)

    expect(calls).toEqual([
      { image_url: CAROUSEL!.files[0], is_carousel_item: 'true', alt_text: 'A baker sliding loaves into a stone oven.' },
      { image_url: CAROUSEL!.files[1], is_carousel_item: 'true' },
      {
        media_type: 'CAROUSEL',
        children: 'c1,c2',
        caption: CAROUSEL!.caption,
        collaborators: '["harbour.bakers"]',
        location_id: '110123456789012',
      },
    ])
    expect(store.json(REPORT).published).toHaveLength(1)
  })

  it('never send alt text on a video slide', async () => {
    const files = [CAROUSEL!.files[0]!, CAROUSEL!.files[1]!.replace(/\.jpg$/, '.mp4')]
    const item = { ...CAROUSEL!, files, options: { alt_text: [null, 'Ignored on a video.'] } }

    const { created: calls } = await created(item)

    expect(calls.slice(0, 2)).toEqual([
      { image_url: files[0], is_carousel_item: 'true' },
      { media_type: 'VIDEO', video_url: files[1], is_carousel_item: 'true' },
    ])
  })
})

describe('the options of a reel', () => {
  it('send collaborators, location, the cover frame and share to feed on the REELS container', async () => {
    const { created: calls } = await created(REEL)

    expect(calls).toEqual([
      {
        media_type: 'REELS',
        video_url: REEL!.files[0],
        caption: REEL!.caption,
        share_to_feed: 'false',
        collaborators: '["harbour.bakers","early.loaves"]',
        location_id: '110123456789012',
        thumb_offset: '1200',
      },
    ])
  })

  it('send a cover image, which Meta prefers to the frame', async () => {
    const item = { ...REEL!, options: { cover_url: 'https://media.example.org/q/5b1e9c0d2a7f4e3c8d6b0a1f2e3d4c5b/cover.jpg' } }

    const { created: calls } = await created(item)

    expect(calls[0]).toEqual({
      media_type: 'REELS',
      video_url: REEL!.files[0],
      caption: REEL!.caption,
      share_to_feed: 'true',
      cover_url: 'https://media.example.org/q/5b1e9c0d2a7f4e3c8d6b0a1f2e3d4c5b/cover.jpg',
    })
  })
})

describe('an item without options, as queued before them', () => {
  it('is published as before: a reel shared to the feed, nothing else added', async () => {
    const { created: calls } = await created(manifest.items[0])

    expect(calls).toEqual([
      { media_type: 'REELS', video_url: manifest.items[0]!.files[0], caption: manifest.items[0]!.caption, share_to_feed: 'true' },
    ])
  })
})

describe('invalid options', () => {
  it('skip the item with a warning, as any invalid item', async () => {
    const store = memoryBucket({ 'manifest.json': invalidOptions })
    const instagram = simulatedInstagram()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(instagram.created()).toHaveLength(1)
    expect(store.json('containers.json').items).toHaveProperty(['valid-reel'])
    expect(store.json(REPORT).warnings).toEqual([
      'manifest.json: item 1 skipped, options is not an object',
      'manifest.json: item 2 skipped, options.collaborators is not a list of 1 to 3 Instagram usernames',
      'manifest.json: item 3 skipped, options.collaborators is not a list of 1 to 3 Instagram usernames',
      'manifest.json: item 4 skipped, options.location_id is not a numeric id',
      'manifest.json: item 5 skipped, options.alt_text is for posts only',
      'manifest.json: item 6 skipped, options.alt_text does not have one entry per file',
      'manifest.json: item 7 skipped, options.alt_text has an entry that is not text of 1 to 1000 characters or null',
      'manifest.json: item 8 skipped, options.share_to_feed is for reels only',
      'manifest.json: item 9 skipped, options.thumb_offset is not a whole number of milliseconds',
      'manifest.json: item 10 skipped, options.cover_url is not a URL',
    ])
  })
})
