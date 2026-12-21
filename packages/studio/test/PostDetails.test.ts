// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import type { CalendarPost } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

const recorded: CalendarPost = {
  id: calendarId('published/2026-12-20-seed', 'reel'),
  cf: 'published/2026-12-20-seed',
  name: 'Seed round',
  kind: 'reel',
  date: '2026-12-20',
  time: '12:30',
  state: 'published',
  dateSource: 'publication',
  alsoIn: [{ dateSource: 'queue', cf: '2026-12-20-seed' }],
  published: { media: '1789', permalink: 'https://www.instagram.com/reel/DAbc/' },
}
const planned: CalendarPost = { id: calendarId('drafts/2026-12-21-x', 'image'), cf: 'drafts/2026-12-21-x', name: 'Planned', kind: 'image', date: '2026-12-21', state: 'planned', dateSource: 'folder' }

const mountWith = (posts: CalendarPost[]) =>
  mount(CalendarMonth, { props: { year: 2026, month: 12, today: '2026-12-19', posts }, attachTo: document.body })

describe('CalendarMonth post details', () => {
  it('opens the details of a post when its chip is clicked', async () => {
    const wrapper = mountWith([recorded, planned])
    expect(wrapper.find('[aria-label="Post details"]').exists()).toBe(false)

    await wrapper.get('[data-date="2026-12-20"] button.chip').trigger('click')

    const panel = wrapper.get('[aria-label="Post details"]')
    expect(panel.get('h2').text()).toBe('Seed round')
    const fields = Object.fromEntries(panel.findAll('dt').map((dt, index) => [dt.text(), panel.findAll('dd')[index].text()]))
    expect(fields).toMatchObject({
      Format: 'Reel',
      State: 'Published',
      Date: 'Sun 20 Dec 2026, 12:30',
      'Date source': 'publication.json',
      Folder: 'published/2026-12-20-seed',
      'Also in': 'queue (2026-12-20-seed)',
    })
    const link = panel.get('a.permalink')
    expect(link.attributes('href')).toBe('https://www.instagram.com/reel/DAbc/')
    expect(link.attributes('target')).toBe('_blank')
    expect(wrapper.get('[data-date="2026-12-20"] button.chip').attributes('aria-expanded')).toBe('true')
    wrapper.unmount()
  })

  it('shows no permalink nor alsoIn for a post without them, and closes', async () => {
    const wrapper = mountWith([recorded, planned])

    await wrapper.get('[data-date="2026-12-21"] button.chip').trigger('click')
    const panel = wrapper.get('[aria-label="Post details"]')
    expect(panel.get('h2').text()).toBe('Planned')
    expect(panel.findAll('dt').map((dt) => dt.text())).not.toContain('Also in')
    expect(panel.find('a.permalink').exists()).toBe(false)

    await panel.get('button[aria-label="Close details"]').trigger('click')
    expect(wrapper.find('[aria-label="Post details"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('closes the details with Escape', async () => {
    const wrapper = mountWith([recorded])

    await wrapper.get('button.chip').trigger('click')
    await wrapper.get('[aria-label="Post details"]').trigger('keydown', { key: 'Escape' })

    expect(wrapper.find('[aria-label="Post details"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
