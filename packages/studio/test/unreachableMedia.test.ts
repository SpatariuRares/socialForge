// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mount } from '@vue/test-utils'
import { readQueueCalendar } from '../server/publishing/sources/queue'
import { withAttention } from '../server/publishing/attention'
import ProfileForm from '../src/setup/ProfileForm.vue'
import SettingsView from '../src/setup/SettingsView.vue'
import PublishAll from '../src/publishing/components/PublishAll.vue'
import type { CalendarPost } from '../shared/calendar'
import type { StoredProfile } from '../shared/setup'
import { offered } from './offered'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

const S3 = 'https://' + 'a'.repeat(32) + '.r2.cloudflarestorage.com'
let queueDir: string

beforeEach(async () => {
  queueDir = await mkdtemp(join(tmpdir(), 'studio-unreachable-'))
})
afterEach(async () => {
  await rm(queueDir, { recursive: true, force: true })
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

const item = (id: string, host: string) => ({
  id, kind: 'post', at: '2026-12-21T12:30:00+01:00', name: id, cf: `caroselli/programmati/${id}`, caption: 'A caption.',
  files: [`${host}/${'b'.repeat(32)}/${id}-post-1.jpg`, `${host}/${'b'.repeat(32)}/${id}-post-2.jpg`],
  keys: [`${'b'.repeat(32)}/${id}-post-1.jpg`, `${'b'.repeat(32)}/${id}-post-2.jpg`],
})

describe('a queued item with media Instagram cannot download', () => {
  it('is marked on the calendar and listed first in Needs attention', async () => {
    await writeFile(join(queueDir, 'manifest.json'), JSON.stringify({
      version: 1,
      items: [item('2026-12-21-wiz', S3), item('2026-12-22-fine', 'https://media.example.org')],
    }))
    const source = () => readQueueCalendar({ dir: queueDir })
    const data = await withAttention(source, { today: () => '2026-12-21' })()

    expect(data.posts.map((post) => [post.queueItem, post.unreachableMedia])).toEqual([
      ['2026-12-21-wiz', true],
      ['2026-12-22-fine', undefined],
    ])
    expect(data.attention?.[0]).toEqual({
      kind: 'unreachable-media',
      post: queueCalendarId('2026-12-21-wiz'),
      date: '2026-12-21',
      message: 'queued with an address Instagram cannot download: fix the public media address in Settings, then unschedule it and publish it again',
    })
  })
})

const profile: StoredProfile = {
  id: 'spat-i00', handle: 'spat.i00', timeZone: 'Europe/Rome', project: '/p', folders: {}, publishTimes: ['12:30'],
  queue: { accountId: 'a'.repeat(32), privateBucket: 'social-forge-queue', publicBucket: 'social-forge-media', publicUrl: S3 },
}

describe('a saved public media address Instagram cannot download from', () => {
  it('is named under its field as soon as the form opens', () => {
    const wrapper = mount(ProfileForm, { props: { profile, timeZone: 'Europe/Rome' } })
    const input = wrapper.get('input[name="publicUrl"]')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.element.parentElement?.querySelector('.field-error')?.textContent).toContain("R2's S3 API address")
  })

  it('is flagged on the profile in the list of Settings', () => {
    const wrapper = mount(SettingsView, { props: { setup: { managed: 'studio', timeZone: 'Europe/Rome', profiles: [profile] } as never, profiles: [] } })
    expect(wrapper.get('.tags').text()).toBe('Media address unusable')
  })

  it('turns off Publish all, with the reason', () => {
    const posts: CalendarPost[] = offered([{
      id: calendarId('a', 'carousel'), cf: 'a', name: 'a', kind: 'carousel', date: '2026-12-22', state: 'planned', readiness: 'approved', dateSource: 'folder',
    }], { scheduling: { times: [] }, today: '2026-12-21' })
    const wrapper = mount(PublishAll, { props: { posts, today: '2026-12-21', problem: 'The public media address is wrong.' } })
    expect(wrapper.get('button.publish-all').attributes('disabled')).toBeDefined()
    expect(wrapper.get('.blocked').text()).toBe('The public media address is wrong.')
  })
})
