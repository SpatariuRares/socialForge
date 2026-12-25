// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import CalendarReminders from '../src/publishing/components/CalendarReminders.vue'
import PostDetails from '../src/publishing/components/PostDetails.vue'

const today = '2026-12-21'
const ready: CalendarPost = {
  id: 'approved/2026-12-22-harbour#image', cf: 'approved/2026-12-22-harbour', name: 'Harbour',
  kind: 'image', date: '2026-12-22', state: 'planned', readiness: 'approved',
}
const draft: CalendarPost = { ...ready, id: 'drafts/2026-12-23-lights#image', readiness: 'draft' }

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the reminders of the calendar', () => {
  it('download one file, counting only the posts that have a reminder', async () => {
    const wrapper = mount(CalendarReminders, { props: { posts: [ready, draft], today } })
    expect(wrapper.find('.reminders-panel').exists()).toBe(false)

    await wrapper.get('.reminders-toggle').trigger('click')

    expect(wrapper.get('.reminders-toggle').attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('a.download').text()).toBe('Download 1 reminder (.ics)')
    expect(wrapper.get('a.download').attributes('href')).toBe('/api/reminders.ics')
    expect(wrapper.text()).toContain('a post moved later does not move in your calendar')
  })

  it('are not offered when no post has one', () => {
    expect(mount(CalendarReminders, { props: { posts: [draft], today } }).find('button').exists()).toBe(false)
  })
})

describe('the reminder of one post', () => {
  it('is offered in the details of a Ready post, not of a draft', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"formats":[]}', { status: 200 })))
    const wrapper = mount(PostDetails, { props: { post: ready, today } })
    await flushPromises()
    expect(wrapper.get('a.reminder').attributes('href')).toBe('/api/reminders.ics?post=approved%2F2026-12-22-harbour%23image')

    await wrapper.setProps({ post: draft })
    expect(wrapper.find('a.reminder').exists()).toBe(false)
  })
})
