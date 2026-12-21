// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import FolderPicker from '../src/setup/FolderPicker.vue'
import { activeProfile } from '../src/shell/profile'
import type { SetupState, StoredProfile } from '../shared/setup'

const PAGE = '/Users/me/dev/spAttI'
const found = {
  content: `${PAGE}/content`,
  renders: `${PAGE}/.reelforge-renders`,
  carouselScheduled: `${PAGE}/out/caroselli/programmati`,
  reelDrafts: `${PAGE}/out/reel/bozze`,
  carouselDrafts: `${PAGE}/out/caroselli/bozze`,
}
const stored = (handle: string, extra: Partial<StoredProfile> = {}): StoredProfile => ({
  id: handle.replace(/\./g, '-'),
  handle,
  timeZone: 'Europe/Rome',
  project: `/Users/me/dev/${handle}`,
  folders: { content: `/Users/me/dev/${handle}/content` },
  ...extra,
})
const state = (profiles: StoredProfile[]): SetupState => ({ managed: 'studio', file: '/Users/me/Library/Application Support/Social Forge Studio/profiles.json', profiles, timeZone: 'Europe/Rome' })
const KEYS = { accessKeyId: '0123456789abcdef0123456789abcdef', secretAccessKey: 'f'.repeat(64) }
const QUEUE = { accountId: 'a'.repeat(32), privateBucket: 'spati-queue', publicBucket: 'spati-media', publicUrl: 'https://media.example.org' }

/** A reply the server refuses with. */
class Refusal {
  constructor(readonly status: number, readonly error: string) {}
}
type Reply = unknown | ((body: unknown) => unknown)
/** A fetch answering GETs and POSTs by path; every POST is recorded with its body. */
function stubFetch(replies: Record<string, Reply>) {
  const posts: { url: string; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.split('?')[0]
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (init?.method === 'POST') posts.push({ url: path, body })
      const key = `${init?.method ?? 'GET'} ${path}`
      const reply = key in replies ? replies[key] : undefined
      if (reply === undefined) return new Response('{}', { status: 404 })
      const value = typeof reply === 'function' ? (reply as (body: unknown) => unknown)(body) : reply
      if (value instanceof Refusal) return new Response(JSON.stringify({ error: value.error }), { status: value.status })
      return new Response(JSON.stringify(value))
    }),
  )
  return posts
}

async function mountAt(path: string) {
  window.history.replaceState(null, '', path)
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  await flushPromises()
  return wrapper
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  document.body.innerHTML = ''
  activeProfile.apiBase = '/api'
  window.history.replaceState(null, '', '/')
})

describe('the first run', () => {
  it('with no profile, opens setup instead of the calendar', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [] }, 'GET /api/setup': state([]) })
    const wrapper = await mountAt('/')

    expect(wrapper.get('h1').text()).toBe('Set up Studio')
    expect(wrapper.text()).toContain('profiles.json')
    expect(wrapper.find('.calendar').exists()).toBe(false)
    // Nothing to go back to on the first run.
    expect(wrapper.findAll('.profile-form button').map((button) => button.text())).not.toContain('Cancel')
  })

  it('picks the project folder, shows what it found and what is missing, and saves the profile', async () => {
    const posts = stubFetch({
      'GET /api/profiles': { profiles: [] },
      'GET /api/setup': state([]),
      'POST /api/setup/folders': (body: { path?: string }) =>
        body.path === `/Users/me/dev`
          ? { path: '/Users/me/dev', parent: '/Users/me', home: '/Users/me', folders: [{ name: 'spAttI', path: PAGE, project: true }] }
          : { path: '/Users/me', home: '/Users/me', folders: [{ name: 'dev', path: '/Users/me/dev', project: false }] },
      'POST /api/setup/detect': { project: PAGE, folders: found },
      'POST /api/setup/profiles': { ...state([stored('spat.i00')]), saved: 'spat-i00' },
    })
    const wrapper = await mountAt('/')

    await wrapper.get('input[name="handle"]').setValue('spat.i00')
    expect((wrapper.get('input[name="timeZone"]').element as HTMLInputElement).value).toBe('Europe/Rome')
    await wrapper.findAll('button').find((button) => button.text() === 'Choose folder')!.trigger('click')
    await flushPromises()
    await wrapper.findAll('.folder').find((row) => row.text() === 'dev')!.trigger('click')
    await flushPromises()
    await wrapper.get('.choose-row').trigger('click')
    await flushPromises()

    const rows = wrapper.findAll('table.folders tr').map((row) => row.text())
    expect(rows[0]).toContain('Posts')
    expect(rows[0]).toContain('content')
    const missing = wrapper.findAll('table.folders tr.missing').map((row) => row.find('th').text())
    expect(missing).toEqual(['Scheduled reels', 'Published reels', 'Published carousels'])

    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    expect(posts.find((post) => post.url === '/api/setup/profiles')?.body).toEqual({ handle: 'spat.i00', timeZone: 'Europe/Rome', project: PAGE, folders: found, publishTimes: ['12:30', '18:30'], readingSchedule: '2-7-28' })
  })

  it('puts a refused field in focus, marked, with the reason next to it', async () => {
    stubFetch({
      'GET /api/profiles': { profiles: [] },
      'GET /api/setup': state([]),
      'POST /api/setup/profiles': new Refusal(422, '"Europa/Roma" is not a time zone'),
    })
    const wrapper = await mountAt('/')

    await wrapper.get('input[name="handle"]').setValue('spat.i00')
    await wrapper.get('input[name="timeZone"]').setValue('Europa/Roma')
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    const zone = wrapper.get('input[name="timeZone"]')
    expect(zone.attributes('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(zone.element)
    expect(zone.element.closest('label')!.textContent).toContain('"Europa/Roma" is not a time zone')
  })

  it('shows a refused folder under its own row, with its Choose button in focus', async () => {
    const { content: _, ...withoutPosts } = found
    stubFetch({
      'GET /api/profiles': { profiles: [] },
      'GET /api/setup': state([]),
      'POST /api/setup/folders': (body: { path?: string }) =>
        body.path === `/Users/me/dev`
          ? { path: '/Users/me/dev', parent: '/Users/me', home: '/Users/me', folders: [{ name: 'spAttI', path: PAGE, project: true }] }
          : { path: '/Users/me', home: '/Users/me', folders: [{ name: 'dev', path: '/Users/me/dev', project: false }] },
      'POST /api/setup/detect': { project: PAGE, folders: withoutPosts },
      'POST /api/setup/profiles': new Refusal(422, 'Choose the Posts folder: Studio reads the posts from it'),
    })
    const wrapper = await mountAt('/')

    await wrapper.get('input[name="handle"]').setValue('spat.i00')
    await wrapper.findAll('button').find((button) => button.text() === 'Choose folder')!.trigger('click')
    await flushPromises()
    await wrapper.findAll('.folder').find((row) => row.text() === 'dev')!.trigger('click')
    await flushPromises()
    await wrapper.get('.choose-row').trigger('click')
    await flushPromises()
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    const rows = wrapper.findAll('table.folders tr')
    expect(rows[0].find('th').text()).toBe('Posts')
    expect(rows[1].text()).toBe('Choose the Posts folder: Studio reads the posts from it')
    const choose = rows[0].get('button[name="content"]')
    expect(choose.attributes('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(choose.element)
    expect(wrapper.find('p.error').exists()).toBe(false)
  })

  it('links each Cloudflare field to the page that shows it, in a new tab', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [] }, 'GET /api/setup': state([]) })
    const wrapper = await mountAt('/')

    const links = wrapper.findAll('section[aria-labelledby="queue-title"] a').map((link) => [link.text(), link.attributes('href'), link.attributes('target')])
    expect(links).toEqual([
      ['Workers & Pages', 'https://dash.cloudflare.com/?to=/:account/workers-and-pages', '_blank'],
      ["Cloudflare's guide", 'https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/', '_blank'],
      ['R2', 'https://dash.cloudflare.com/?to=/:account/r2/overview', '_blank'],
      ["Cloudflare's guide", 'https://developers.cloudflare.com/r2/buckets/public-buckets/', '_blank'],
    ])
  })

  it('with a queue, asks for the R2 keys of the new profile, then opens its calendar', async () => {
    const profile = stored('spat.i00', { queue: QUEUE })
    let created = false
    const posts = stubFetch({
      'GET /api/profiles': () => ({ profiles: created ? [{ id: 'spat-i00', label: '@spat.i00' }] : [] }),
      'GET /api/setup': () => state(created ? [profile] : []),
      'POST /api/setup/detect': { project: PAGE, folders: found },
      'POST /api/setup/profiles': () => {
        created = true
        return { ...state([profile]), saved: 'spat-i00' }
      },
      'GET /api/p/spat-i00/credentials': { r2: true, connected: false, source: 'none', store: { available: true, name: 'Keychain' }, variables: { accessKeyId: 'A', secretAccessKey: 'B' }, buckets: { queue: 'spati-queue', media: 'spati-media' } },
      'POST /api/p/spat-i00/credentials': { r2: true, connected: true, source: 'store', store: { available: true, name: 'Keychain' }, variables: { accessKeyId: 'A', secretAccessKey: 'B' } },
      'GET /api/calendar': { posts: [], planning: true },
      'GET /api/credentials': { r2: true, connected: true, source: 'store', store: { available: true, name: 'Keychain' }, variables: { accessKeyId: 'A', secretAccessKey: 'B' } },
    })
    const wrapper = await mountAt('/')
    await wrapper.get('input[name="handle"]').setValue('spat.i00')
    // The picker is the way in; detection is what fills the folders.
    await wrapper.findAll('button').find((button) => button.text() === 'Choose folder')!.trigger('click')
    await flushPromises()
    wrapper.findComponent(FolderPicker).vm.$emit('choose', PAGE)
    await flushPromises()
    await wrapper.get('input[name="accountId"]').setValue(QUEUE.accountId)
    await wrapper.get('input[name="privateBucket"]').setValue(QUEUE.privateBucket)
    await wrapper.get('input[name="publicBucket"]').setValue(QUEUE.publicBucket)
    await wrapper.get('input[name="publicUrl"]').setValue(QUEUE.publicUrl)
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('#keys-title').text()).toBe('R2 keys for @spat.i00')
    await wrapper.get('input[name="accessKeyId"]').setValue(KEYS.accessKeyId)
    await wrapper.get('input[name="secretAccessKey"]').setValue(KEYS.secretAccessKey)
    await wrapper.get('form.keys-form').trigger('submit')
    await flushPromises()
    await flushPromises()

    expect(posts.find((post) => post.url === '/api/p/spat-i00/credentials')?.body).toEqual(KEYS)
    expect(wrapper.find('h1').exists() && wrapper.get('h1').text()).not.toBe('Set up Studio')
    expect(wrapper.find('.calendar').exists()).toBe(true)
    expect(wrapper.get('.mode').text()).toBe('Planning on')
    expect(document.body.innerHTML).not.toContain(KEYS.secretAccessKey)
  })
})

describe('Settings', () => {
  it('creates, edits and clears the series description for just this profile and keeps it through renaming and archiving', async () => {
    const profiles = [stored('north'), stored('south')]
    const requests = stubFetch({
      'GET /api/profiles': { profiles: profiles.map(({ id }) => ({ id, label: '@' + id })) },
      'GET /api/setup': state(profiles),
      'GET /api/p/north/calendar': { posts: [] },
      'GET /api/p/south/calendar': { posts: [] },
    })
    let wrapper = await mountAt('/settings?series=north')
    const description = () => wrapper.get<HTMLTextAreaElement>('textarea[aria-label="Series description"]')
    await wrapper.get('input[aria-label="New series name"]').setValue('Weekly')
    await description().setValue('One idea per week.')
    await wrapper.get('form.add-series').trigger('submit')
    expect(wrapper.get('[aria-label="Weekly colors"]').text()).toContain('One idea per week.')
    expect(description().element.value).toBe('')
    await wrapper.get('[aria-label="Edit series Weekly"]').trigger('click')
    expect(description().element.value).toBe('One idea per week.')
    await description().setValue('This edit will be cancelled')
    await description().trigger('keydown', { key: 'Escape' })
    await wrapper.get('[aria-label="Edit series Weekly"]').trigger('click')
    expect(description().element.value).toBe('One idea per week.')
    const revised = 'A practical example.\nOne useful link.'
    await description().setValue(revised)
    await wrapper.get('input[aria-label="Series name"]').setValue('Journal')
    await wrapper.get('form.edit-series').trigger('submit')
    await wrapper.get('[aria-label="Archive Journal"]').trigger('click')
    expect(wrapper.get('.archived').text()).toContain(revised)
    wrapper.unmount()
    wrapper = await mountAt('/settings?series=south')
    await wrapper.get('input[aria-label="New series name"]').setValue('Journal')
    await wrapper.get('form.add-series').trigger('submit')
    await wrapper.get('[aria-label="Edit series Journal"]').trigger('click')
    expect(description().element.value).toBe('')
    wrapper.unmount()
    wrapper = await mountAt('/settings?series=north')
    await wrapper.get('[aria-label="Restore Journal"]').trigger('click')
    await wrapper.get('[aria-label="Edit series Journal"]').trigger('click')
    expect(description().element.value).toBe(revised)
    await description().setValue('   ')
    await wrapper.get('form.edit-series').trigger('submit')
    wrapper.unmount()
    wrapper = await mountAt('/settings?series=north')
    await wrapper.get('[aria-label="Edit series Journal"]').trigger('click')
    expect(description().element.value).toBe('')
    expect(requests).toEqual([])
    wrapper.unmount()
  })

  it('keeps new series colors in creation order when a later series gets its first post', async () => {
    const now = new Date()
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-12`
    stubFetch({
      'GET /api/profiles': { profiles: [{ id: 'notes', label: '@notes' }] },
      'GET /api/setup': state([stored('notes')]),
      'GET /api/calendar': { posts: [{ id: 'a', cf: 'published/a', name: 'Story', date, state: 'published', kind: 'carousel' }] },
    })
    const wrapper = await mountAt('/settings?series=notes')
    for (const name of ['Zebra', 'Ant']) {
      await wrapper.get('input[aria-label="New series name"]').setValue(name)
      await wrapper.get('form.add-series').trigger('submit')
    }
    const ant = wrapper.get('[aria-label="Ant colors"] [aria-pressed="true"]').attributes('data-color')
    await wrapper.get('button.open-calendar').trigger('click')
    await flushPromises()
    await wrapper.get('.chip').trigger('click')
    await wrapper.get('select[aria-label="Editorial series"]').setValue('Ant')
    expect(wrapper.get('.post').attributes('style')).toContain(ant)
    wrapper.unmount()
  })

  it('manages the chosen channel’s series without changing the open profile or publishing settings', async () => {
    const profiles = [stored('first'), stored('second')]
    const now = new Date()
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-12`
    const post = { id: 'a', cf: 'published/a', name: 'Existing post', date, state: 'published', kind: 'carousel', series: 'Original' }
    const requests = stubFetch({
      'GET /api/profiles': { profiles: profiles.map(({ id }) => ({ id, label: '@' + id })) },
      'GET /api/setup': state(profiles),
      'GET /api/p/second/calendar': { posts: [post] },
      'GET /api/p/first/calendar': { posts: [] },
    })
    const wrapper = await mountAt('/settings')
    await wrapper.get('[aria-label="Series for @second"]').trigger('click')
    await flushPromises()
    expect(activeProfile.id).toBe('first')
    const add = async (value: string) => {
      await wrapper.get('input[aria-label="New series name"]').setValue(value)
      await wrapper.get('form.add-series').trigger('submit')
    }
    await add('  Weekly   notes ')
    await add('weekly notes')
    expect(wrapper.get('[role="alert"]').text()).toContain('already')
    expect(wrapper.findAll('.presets')).toHaveLength(2)
    await add('Another column')
    const assigned = wrapper.get('[aria-label="Weekly notes colors"] [aria-pressed="true"]').attributes('data-color')
    await wrapper.get('[aria-label="Original colors"] [aria-label="Rose"]').trigger('click')
    await wrapper.get('[aria-label="Edit series Original"]').trigger('click')
    await wrapper.get('[aria-label="Series name"]').setValue('Journal')
    await wrapper.get('form.edit-series').trigger('submit')
    expect(wrapper.find('[aria-label="Journal colors"] [aria-label="Rose"][aria-pressed="true"]').exists()).toBe(true)
    await wrapper.get('[aria-label="Archive Weekly notes"]').trigger('click')
    await wrapper.get('button.series-back').trigger('click')
    await wrapper.get('[aria-label="Series for @first"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('Weekly notes')
    expect(wrapper.text()).not.toContain('Journal')
    await wrapper.get('button.series-back').trigger('click')
    await wrapper.get('[aria-label="Edit @second"]').trigger('click')
    await wrapper.get('input[name="handle"]').setValue('unsaved')
    await wrapper.get('[aria-label="Series for @second"]').trigger('click')
    await flushPromises()
    await wrapper.get('[aria-label="Restore Weekly notes"]').trigger('click')
    await wrapper.get('[aria-label="Archive Journal"]').trigger('click')
    await wrapper.get('button.series-back').trigger('click')
    expect(wrapper.get<HTMLInputElement>('input[name="handle"]').element.value).toBe('unsaved')
    await wrapper.get('button.back').trigger('click')
    await wrapper.get('[aria-label="Series for @second"]').trigger('click')
    await wrapper.get('button.open-calendar').trigger('click')
    await flushPromises()
    expect(wrapper.get('.chip .series').text()).toContain('Journal')
    await wrapper.get('.chip').trigger('click')
    const field = wrapper.get('select[aria-label="Editorial series"]')
    expect(field.text()).toContain('Weekly notes')
    await field.setValue('Weekly notes')
    expect(wrapper.get('.chip .series').text()).toContain('Weekly notes')
    expect(wrapper.get('.post').attributes('style')).toContain(assigned)
    expect(field.text()).not.toContain('Journal')
    expect(requests).toEqual([])
    wrapper.unmount()
  })

  const many = ['spat.i00', 'auxio.it', 'cucina.lenta', 'bici.urbana', 'foto.notte', 'libri.brevi', 'mare.dentro', 'orto.city']

  it('opens from the gear in the masthead at /settings', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] }, 'GET /api/setup': state([stored('spat.i00')]), 'GET /api/calendar': { posts: [] } })
    const wrapper = await mountAt('/')

    await wrapper.get('a[aria-label="Settings"]').trigger('click', { button: 0 })
    await flushPromises()

    expect(window.location.pathname).toBe('/settings')
    expect(wrapper.get('h1').text()).toBe('Settings')
    expect(wrapper.get('a[aria-label="Settings"]').attributes('aria-current')).toBe('page')
    expect(wrapper.find('nav a[aria-current="page"]').exists()).toBe(false)
  })

  it('lists every profile, finds one by handle among many, and edits it', async () => {
    const profiles = many.map((handle) => stored(handle))
    const posts = stubFetch({
      'GET /api/profiles': { profiles: profiles.map((profile) => ({ id: profile.id, label: `@${profile.handle}` })) },
      'GET /api/setup': state(profiles),
      'POST /api/setup/profiles/foto-notte': (body: StoredProfile) => ({ ...state(profiles.map((profile) => (profile.id === 'foto-notte' ? { ...profile, ...body } : profile))), saved: 'foto-notte' }),
    })
    const wrapper = await mountAt('/settings')

    expect(wrapper.findAll('.list li .handle')).toHaveLength(8)
    await wrapper.get('input[type="search"][placeholder="Find a profile"]').setValue('foto')
    expect(wrapper.findAll('.list li .handle').map((handle) => handle.text())).toEqual(['@foto.notte'])

    await wrapper.get('button[aria-label="Edit @foto.notte"]').trigger('click')
    expect(wrapper.get('#editor-title').text()).toBe('@foto.notte')
    expect((wrapper.get('input[name="handle"]').element as HTMLInputElement).value).toBe('foto.notte')
    await wrapper.get('input[name="timeZone"]').setValue('America/New_York')
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()

    expect(posts.at(-1)).toMatchObject({ url: '/api/setup/profiles/foto-notte', body: { handle: 'foto.notte', timeZone: 'America/New_York' } })
    expect(wrapper.find('#editor-title').exists()).toBe(false)
  })

  it('opens the form of one profile from /settings?edit=<id>, the link Publish gives to connect the queue', async () => {
    const profiles = many.map((handle) => stored(handle))
    stubFetch({
      'GET /api/profiles': { profiles: profiles.map((profile) => ({ id: profile.id, label: `@${profile.handle}` })) },
      'GET /api/setup': state(profiles),
    })
    const wrapper = await mountAt('/settings?edit=foto-notte')
    expect(wrapper.get('#editor-title').text()).toBe('@foto.notte')
  })

  it('adds a profile with the same form', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] }, 'GET /api/setup': state([stored('spat.i00')]) })
    const wrapper = await mountAt('/settings')

    await wrapper.findAll('button').find((button) => button.text() === 'Add profile')!.trigger('click')

    expect(wrapper.get('#editor-title').text()).toBe('New profile')
    expect(wrapper.find('input[name="handle"]').exists()).toBe(true)
    expect(wrapper.findAll('.profile-form button').map((button) => button.text())).toContain('Cancel')
  })

  it('starts a new profile with the publish times 12:30 and 18:30, and shows a refused time under its field', async () => {
    const posts = stubFetch({
      'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] },
      'GET /api/setup': state([stored('spat.i00')]),
      'POST /api/setup/profiles': new Refusal(400, 'Publish times: "9:00" is not a time HH:MM'),
    })
    const wrapper = await mountAt('/settings')
    await wrapper.findAll('button').find((button) => button.text() === 'Add profile')!.trigger('click')
    const field = wrapper.get('input[name="publishTimes"]')
    expect((field.element as HTMLInputElement).value).toBe('12:30, 18:30')

    await field.setValue('9:00, 18:30')
    await wrapper.get('form.profile-form').trigger('submit')
    await flushPromises()
    expect(posts.at(-1)?.body).toMatchObject({ publishTimes: ['9:00', '18:30'] })
    expect(field.attributes('aria-invalid')).toBe('true')
    expect(field.element.closest('label')!.querySelector('.field-error')!.textContent).toBe('Publish times: "9:00" is not a time HH:MM')
  })

  it('edits the publish times of a profile, the defaults for one saved before they existed', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] }, 'GET /api/setup': state([stored('spat.i00', { publishTimes: ['09:00', '21:00'] }), stored('auxio.it')]) })
    const wrapper = await mountAt('/settings?edit=spat-i00')
    expect((wrapper.get('input[name="publishTimes"]').element as HTMLInputElement).value).toBe('09:00, 21:00')
  })

  it('shows the publish times in use as the value, not as a placeholder, and says how a second time is used', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }] }, 'GET /api/setup': state([stored('spat.i00', { publishTimes: ['12:30', '18:30'] })]) })
    const wrapper = await mountAt('/settings?edit=spat-i00')
    const field = wrapper.get('input[name="publishTimes"]')

    expect((field.element as HTMLInputElement).value).toBe('12:30, 18:30')
    expect(field.attributes('placeholder')).toBeUndefined()
    expect(field.element.closest('label')!.textContent).toContain(
      'A planned post starts at the first time of its day. When that slot is taken, or too close to another post, Publish offers the next time of the same day instead.',
    )
  })

  it('removes a profile after a confirmation that names its keys', async () => {
    const profiles = [stored('spat.i00', { queue: QUEUE }), stored('auxio.it')]
    const posts = stubFetch({
      'GET /api/profiles': { profiles: [{ id: 'spat-i00', label: '@spat.i00' }, { id: 'auxio-it', label: '@auxio.it' }] },
      'GET /api/setup': state(profiles),
      'POST /api/setup/profiles/spat-i00/remove': state([profiles[1]]),
    })
    const wrapper = await mountAt('/settings')

    await wrapper.get('button[aria-label="Remove @spat.i00"]').trigger('click')
    expect(posts).toEqual([])
    expect(wrapper.text()).toContain('Remove @spat.i00 and its keys?')
    await wrapper.get('.confirm-remove').trigger('click')
    await flushPromises()

    expect(posts).toEqual([{ url: '/api/setup/profiles/spat-i00/remove', body: {} }])
    expect(wrapper.get('[role="status"]').text()).toContain('@spat.i00 removed')
  })

  it('with environment settings, says where to change the profiles and offers no editing', async () => {
    stubFetch({ 'GET /api/profiles': { profiles: [{ id: 'default', label: 'Studio' }] }, 'GET /api/setup': { managed: 'env', profiles: [], timeZone: 'UTC' } })
    const wrapper = await mountAt('/settings')

    expect(wrapper.text()).toContain('These profiles come from the environment settings')
    expect(wrapper.findAll('button').map((button) => button.text())).not.toContain('Add profile')
  })
})

describe('the profile selector with many profiles', () => {
  it('finds a profile by typing and opens it', async () => {
    const list = ['spat.i00', 'auxio.it', 'cucina.lenta', 'bici.urbana', 'foto.notte', 'libri.brevi'].map((handle) => ({ id: handle.replace('.', '-'), label: `@${handle}` }))
    stubFetch({ 'GET /api/profiles': { profiles: list }, 'GET /api/setup': { managed: 'env', profiles: [], timeZone: 'UTC' }, 'GET /api/p/spat-i00/calendar': { posts: [] }, 'GET /api/p/libri-brevi/calendar': { posts: [] } })
    const wrapper = await mountAt('/')

    expect(wrapper.find('select[aria-label="Profile"]').exists()).toBe(false)
    await wrapper.get('button[aria-label="Profile"]').trigger('click')
    await wrapper.get('.menu input').setValue('libri')
    expect(wrapper.findAll('[role="option"]').map((option) => option.text())).toEqual(['@libri.brevi'])
    await wrapper.get('.menu input').trigger('keydown', { key: 'Enter' })
    await flushPromises()

    expect(activeProfile.apiBase).toBe('/api/p/libri-brevi')
    expect(wrapper.get('button[aria-label="Profile"]').text()).toBe('@libri.brevi')
  })
})
