// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import type { CalendarPost } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

const post: CalendarPost = {
  id: calendarId('scheduled/2026-12-21-fern-care', 'carousel'),
  cf: 'scheduled/2026-12-21-fern-care',
  name: 'Caring for ferns',
  kind: 'carousel',
  date: '2026-12-21',
  state: 'published',
  dateSource: 'folder',
  hook: 'Your fern is thirsty',
  caption: 'Water twice a week.',
  preview: '/api/preview?id=scheduled%2F2026-12-21-fern-care%23carousel',
  published: { media: '42', permalink: 'https://www.instagram.com/p/DFern/' },
}

const open = async (value: CalendarPost) => {
  const wrapper = mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts: [value] }, attachTo: document.body })
  await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
  return { wrapper, panel: wrapper.get('[aria-label="Post details"]') }
}

describe('post details content', () => {
  it('identifies the series on the calendar entry and in the open post', async () => {
    const { wrapper, panel } = await open({ ...post, series: 'GitHub da salvare' })
    expect(wrapper.get('button.chip').text()).toContain('GitHub da salvare')
    expect(panel.text()).toContain('GitHub da salvare')
    expect(panel.get('.kind').text()).toContain('Carousel')
    wrapper.unmount()
  })

  it('shows the title on the chip and in the panel, with the preview, the hook and the first caption line', async () => {
    const { wrapper, panel } = await open(post)

    expect(wrapper.get('[data-date="2026-12-21"] .name').text()).toBe('Caring for ferns')
    expect(panel.get('h2').text()).toBe('Caring for ferns')
    const image = panel.get('img.preview')
    expect(image.attributes('src')).toBe(post.preview)
    expect(image.attributes('alt')).toBe('Preview of Caring for ferns')
    expect(panel.get('.hook').text()).toBe('Your fern is thirsty')
    expect(panel.get('.caption').text()).toBe('Water twice a week.')
    wrapper.unmount()
  })

  it('shows the folder relative to its configured folder, and keeps Open on Instagram', async () => {
    const { wrapper, panel } = await open(post)

    const fields = Object.fromEntries(panel.findAll('dt').map((dt, index) => [dt.text(), panel.findAll('dd')[index].text()]))
    expect(fields.Folder).toBe('scheduled/2026-12-21-fern-care')
    expect(panel.get('a.permalink').attributes('href')).toBe('https://www.instagram.com/p/DFern/')
    wrapper.unmount()
  })

  it('shows no preview, hook or caption when the post files have none', async () => {
    const { wrapper, panel } = await open({ ...post, hook: undefined, caption: undefined, preview: undefined })

    expect(panel.find('img.preview').exists()).toBe(false)
    expect(panel.find('.hook').exists()).toBe(false)
    expect(panel.find('.caption').exists()).toBe(false)
    wrapper.unmount()
  })
})
