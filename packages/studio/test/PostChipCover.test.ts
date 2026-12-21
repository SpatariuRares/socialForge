// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import type { CalendarPost } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

describe('the calendar chip', () => {
  it('shows the post cover on its day', () => {
    const post: CalendarPost = { id: calendarId('drafts/x', 'image'), cf: 'drafts/x', name: 'X', kind: 'image', date: '2026-12-21', state: 'planned', preview: '/api/preview?id=x' }
    const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [post] } })

    const cover = wrapper.get('[data-date="2026-12-21"] button.chip img.cover')
    expect(cover.attributes('src')).toBe('/api/preview?id=x')
    expect(cover.attributes('alt')).toBe('')
  })
})
