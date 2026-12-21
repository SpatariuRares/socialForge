// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import NeedsAttention from '../src/publishing/components/NeedsAttention.vue'
import type { AttentionItem, CalendarPost } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

const cf = 'published/2026-12-20-bitter-lesson'
const post: CalendarPost = {
  id: calendarId(cf, 'carousel'), cf, name: 'Bitter lesson', kind: 'carousel', date: '2026-12-20',
  state: 'published', dateSource: 'publication', permalink: 'https://www.instagram.com/p/BITTER/',
}

describe('Needs attention, a recorded publication without its media', () => {
  it('names the post and the reason', () => {
    const item: AttentionItem = {
      kind: 'media-unresolved', post: post.id, date: post.date, path: `${cf}/insights.json`,
      message: 'no media of the connected account at https://www.instagram.com/p/BITTER/: its Insights cannot be read; nothing was changed',
    }

    const wrapper = mount(NeedsAttention, { props: { items: [item], posts: [post] } })

    expect(wrapper.get('li').text()).toBe(
      'Media not found Bitter lesson: no media of the connected account at https://www.instagram.com/p/BITTER/: its Insights cannot be read; nothing was changed',
    )
  })
})
