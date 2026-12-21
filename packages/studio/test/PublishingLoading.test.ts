// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PublishingView from '../src/publishing/PublishingView.vue'
import CalendarMonth from '../src/publishing/components/CalendarMonth.vue'
import { activeProfile } from '../src/shell/profile'
import { served } from './offered'
import type { CalendarPost } from '../shared/calendar'
import { calendarId } from '../shared/postIdentity'

afterEach(() => {
  activeProfile.apiBase = '/api'
  activeProfile.timeZone = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function instagramCalendar(name: string) {
  return {
    instagramRefreshMs: 300_000,
    posts: [{ id: calendarId('instagram/1', 'image'), cf: 'instagram/1', name, kind: 'image', date: '2026-12-20', state: 'published', offPlan: true }],
  }
}

describe('the calendar while it loads', () => {
  it('updates the open post and shows new Instagram posts without a manual publication request', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T12:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const planned = {
      id: calendarId('drafts/seed', 'carousel'), cf: 'drafts/seed', name: 'Seed', kind: 'carousel',
      date: '2026-12-20', state: 'planned', readiness: 'approved',
    }
    const permalink = 'https://www.instagram.com/p/SEED/'
    const requests: string[] = []
    let posts: unknown[] = [planned]
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      requests.push(`${init?.method ?? 'GET'} ${url}`)
      return Response.json(url === '/api/calendar' ? served({ posts: posts as CalendarPost[], recording: true, instagramRefreshMs: 300_000 }, { today: '2026-12-20' }) : {})
    })
    const wrapper = mount(PublishingView)
    await flushPromises()
    expect(wrapper.get('.post').classes()).toContain('is-ready')
    await wrapper.get('button[title="Seed"]').trigger('click')
    expect(wrapper.get('details.record-option summary').text()).toBe('Link a post manually')

    posts = [
      { ...planned, state: 'published', publishedElsewhere: true, published: { media: '1', permalink } },
      { id: calendarId('instagram/2', 'image'), cf: 'instagram/2', name: 'A new photo', kind: 'image', date: planned.date, state: 'published', offPlan: true },
    ]
    await vi.advanceTimersByTimeAsync(300_000)
    await flushPromises()
    expect(wrapper.findAll('.post.is-published-elsewhere')).toHaveLength(2)
    expect(wrapper.get('.post.off-plan').text()).toContain('A new photo')
    expect(wrapper.get('details.record-option summary').text()).toBe('Save publication to project (optional)')
    expect(wrapper.get('a.permalink').attributes('href')).toBe(permalink)
    expect(wrapper.find('button.mark-published').exists()).toBe(false)
    expect(requests.every((request) => request.startsWith('GET '))).toBe(true)
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(300_000)
    expect(requests.filter((request) => request === 'GET /api/calendar')).toHaveLength(2)
  })

  it.each(['Instagram', 'network'])('waits for a visible tab and keeps the last published status during a %s failure', async (failure) => {
    vi.useFakeTimers({ now: new Date('2026-12-20T12:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    let reads = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (url !== '/api/calendar') return Response.json({})
      reads++
      if (reads !== 2) return Response.json(instagramCalendar(reads === 1 ? 'Sunrise' : 'Sunset'))
      if (failure === 'network') throw new Error('Offline')
      return Response.json({ posts: [], instagramRefreshMs: 300_000, problems: [{ source: 'instagram', path: 'Instagram API', message: 'Unavailable' }] })
    })
    const wrapper = mount(PublishingView)
    await flushPromises()
    await vi.advanceTimersByTimeAsync(300_000)
    expect(reads).toBe(1)
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(wrapper.get('[role="alert"].error').text()).toContain(failure === 'network' ? 'Could not load' : 'Unavailable')
    expect(wrapper.get('.post').text()).toContain('Sunrise')
    await vi.advanceTimersByTimeAsync(300_000)
    await flushPromises()
    expect(wrapper.get('.post').text()).toContain('Sunset')
    expect(wrapper.find('[role="alert"].error').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps edits when an older refresh finishes late and schedules just one more check', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T12:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    let reads = 0
    let answer!: (response: Response) => void
    vi.stubGlobal('fetch', async (url: string) => {
      if (url !== '/api/calendar') return Response.json({})
      reads++
      if (reads === 2) return new Promise<Response>((resolve) => { answer = resolve })
      return Response.json(instagramCalendar(reads === 1 ? 'Original' : 'Edited'))
    })
    const wrapper = mount(PublishingView)
    await flushPromises()
    await vi.advanceTimersByTimeAsync(300_000)
    expect(reads).toBe(2)
    wrapper.getComponent(CalendarMonth).vm.$emit('changed')
    await flushPromises()
    answer(Response.json(instagramCalendar('Obsolete')))
    await flushPromises()
    expect(wrapper.get('.post').text()).toContain('Edited')
    await vi.advanceTimersByTimeAsync(300_000)
    expect(reads).toBe(4)
    wrapper.unmount()
  })

  it('ignores a response from the previous profile after a switch', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T12:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    let answer!: (response: Response) => void
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/api/calendar') return new Promise<Response>((resolve) => { answer = resolve })
      if (url === '/api/p/new/calendar') return Response.json({ ...instagramCalendar('New profile'), timeZone: 'Europe/Rome' })
      return Response.json({})
    })
    const old = mount(PublishingView)
    await flushPromises()
    old.unmount()
    activeProfile.apiBase = '/api/p/new'
    const current = mount(PublishingView)
    await flushPromises()
    answer(Response.json({ ...instagramCalendar('Old profile'), timeZone: 'America/New_York' }))
    await flushPromises()
    expect(activeProfile.timeZone).toBe('Europe/Rome')
    expect(current.get('.post').text()).toContain('New profile')
    current.unmount()
  })

  it('says it is loading instead of showing an empty plan, then shows the plan', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let answer: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (String(url).includes('/calendar')) return new Promise<Response>((resolve) => { answer = resolve })
      return Promise.resolve(new Response('{}'))
    }))
    const wrapper = mount(PublishingView)
    await flushPromises()

    expect(wrapper.get('[role="status"].loading').text()).toBe('Loading the calendar…')
    expect(wrapper.text()).not.toContain('No posts in this month')
    expect(wrapper.text()).not.toContain('Scheduling off')
    expect(wrapper.find('.summary').exists()).toBe(false)

    answer(new Response(JSON.stringify({ posts: [], scheduling: { times: ['12:30'] } })))
    await flushPromises()
    expect(wrapper.find('.loading').exists()).toBe(false)
    expect(wrapper.find('.summary').exists()).toBe(true)
    expect(wrapper.text()).toContain('Scheduling on')
    await vi.advanceTimersByTimeAsync(600_000)
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/calendar')).toHaveLength(1)
    wrapper.unmount()
  })

  it('says in the header when scheduling is blocked by the media address', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      new Response(String(url).includes('/calendar') ? JSON.stringify({ posts: [], planning: true, scheduling: { times: ['12:30'], problem: 'Bad address.' } }) : '{}')))
    const wrapper = mount(PublishingView)
    await flushPromises()
    const mode = wrapper.get('.mode')
    expect(mode.text()).toBe('Planning on · Scheduling blocked: media address')
    expect(mode.attributes('title')).toBe('Bad address.')
  })
})
