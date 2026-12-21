// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PostDetails from '../src/publishing/components/PostDetails.vue'
import type { CalendarPost } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

const base: CalendarPost = {
  id: calendarId('published/2026-12-20-seed', 'reel'),
  cf: 'published/2026-12-20-seed',
  name: 'Seed round',
  kind: 'reel',
  date: '2026-12-20',
  state: 'published',
}

describe('PostDetails same-theme history', () => {
  it('lists, under each shared theme, the other posts with their format and date', () => {
    const wrapper = mount(PostDetails, {
      props: {
        post: {
          ...base,
          themes: ['Funding', 'Glossary'],
          themeHistory: [
            {
              theme: 'Funding',
              posts: [
                { id: calendarId('a', 'carousel'), name: 'Runway', kind: 'carousel', date: '2026-11-03', state: 'published' },
                { id: calendarId('b', 'reel'), name: 'Valuation', kind: 'reel', date: '2026-12-28', state: 'planned' },
              ],
            },
          ],
        },
      },
    })

    const history = wrapper.get('section.theme-history')
    expect(history.get('h3').text()).toBe('Same theme')
    expect(history.findAll('h4').map((h) => h.text())).toEqual(['Funding'])
    expect(history.findAll('li').map((li) => li.text())).toEqual([
      'Runway · Carousel · Tue 3 Nov 2026',
      'Valuation · Reel · Mon 28 Dec 2026',
    ])
  })

  it('shows no same-theme section for a post without history', () => {
    const wrapper = mount(PostDetails, { props: { post: { ...base, themes: ['Funding'] } } })

    expect(wrapper.find('section.theme-history').exists()).toBe(false)
  })
})
