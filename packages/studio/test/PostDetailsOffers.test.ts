// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PostDetails from '../src/publishing/components/PostDetails.vue'
import type { CalendarPost } from '../shared/calendar'
import type { PostOffers } from '../shared/postOffers'
import { calendarId } from '../shared/postIdentity'

/** PostDetails renders the actions from the post's offers alone, whatever its state or readiness says. */
const no = { ok: false as const, reason: 'Not offered.' }
const none: PostOffers = {
  approve: no, returnToDraft: no, move: no, unplan: no, publish: no, unschedule: no, markPublished: no, export: no,
}
const post: CalendarPost = {
  id: calendarId('published/2026-12-20-seed', 'reel'),
  cf: 'published/2026-12-20-seed',
  name: 'Seed round',
  kind: 'reel',
  date: '2026-12-20',
  state: 'planned',
}

const mountWith = (fields: Partial<CalendarPost>, offers: Partial<PostOffers>) =>
  mount(PostDetails, { props: { post: { ...post, ...fields, offers: { ...none, ...offers } }, today: '2026-12-20', recording: true as const } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('PostDetails renders what the post offers', () => {
  it('shows the planning controls a post offers even when its readiness is neither draft nor approved', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    const wrapper = mountWith({ readiness: undefined }, { move: { ok: true, by: 'plan' } })

    expect(wrapper.find('[aria-label="Editorial planning"]').exists()).toBe(true)
    expect(wrapper.get('.date-control label').text()).toBe('Move to date')
  })

  it('shows no planning controls for a draft that offers no planning change', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    const wrapper = mountWith({ readiness: 'draft' }, {})

    expect(wrapper.find('[aria-label="Editorial planning"]').exists()).toBe(false)
  })

  it('records from the queue when its mark-published offer says so, whatever its state', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    const wrapper = mountWith({ queueItem: 'item-1', state: 'queued' }, { markPublished: { ok: true, by: 'queue' } })

    expect(wrapper.find('button.record').exists()).toBe(true)
    expect(wrapper.find('.permalink-input').exists()).toBe(false)
  })

  it('records the publication Instagram detected when its mark-published offer says so, and links one by hand when it says that', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    const detected = mountWith({ state: 'published' }, { markPublished: { ok: true, by: 'detected' } })
    const manual = mountWith({ state: 'published', publishedElsewhere: true }, { markPublished: { ok: true, by: 'manual' } })

    expect(detected.find('button.record').exists()).toBe(true)
    expect(detected.find('.permalink-input').exists()).toBe(false)
    expect(manual.find('.permalink-input').exists()).toBe(true)
    expect(manual.find('button.record').exists()).toBe(false)
  })
})
