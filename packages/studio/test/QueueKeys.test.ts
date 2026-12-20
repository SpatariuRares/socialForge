// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import type { CredentialsStatus } from '../shared/credentials'

const KEY_ID = '0123456789abcdef0123456789abcdef'
const SECRET = 'f'.repeat(64)

const status = (fields: Partial<CredentialsStatus>): CredentialsStatus => ({
  r2: true,
  connected: false,
  source: 'none',
  store: { available: true, name: 'Keychain' },
  variables: { accessKeyId: 'STUDIO_R2_ACCESS_KEY_ID', secretAccessKey: 'STUDIO_R2_SECRET_ACCESS_KEY' },
  buckets: { queue: 'social-forge-queue', media: 'social-forge-media' },
  ...fields,
})

/** A Studio server: the calendar, the key status, and the answers of the two key routes. */
function server(initial: CredentialsStatus, answers: { save?: [number, unknown]; remove?: [number, unknown] } = {}) {
  let current = initial
  const posts: { url: string; body: unknown }[] = []
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/credentials' && init?.method !== 'POST') return new Response(JSON.stringify(current))
    if (url === '/api/credentials' || url === '/api/credentials/remove') {
      posts.push({ url, body: JSON.parse(String(init?.body)) })
      const [code, body] = (url === '/api/credentials' ? answers.save : answers.remove) ?? [404, {}]
      if (code === 200) current = body as CredentialsStatus
      return new Response(JSON.stringify(body), { status: code })
    }
    return new Response(JSON.stringify({ posts: [], ...(current.connected && { scheduling: { times: ['12:30'] } }) }))
  })
  vi.stubGlobal('fetch', fetch)
  return { fetch, posts }
}

async function open() {
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('connecting the queue with R2 keys', () => {
  it('offers to connect when scheduling has no keys, naming both buckets and the store', async () => {
    server(status({}))
    const wrapper = await open()

    const notice = wrapper.get('[aria-labelledby="connect-title"]')
    expect(notice.get('h2').text()).toBe('Scheduling is off: connect the queue')
    expect(notice.text()).toContain('social-forge-queue')
    expect(notice.text()).toContain('social-forge-media')
    expect(notice.text()).toContain('Keychain')
    expect(wrapper.get('.mode').text()).toBe('Scheduling off')
  })

  it('links to where Cloudflare makes the keys, in a new tab, with the steps for this profile\'s buckets', async () => {
    server(status({}))
    const wrapper = await open()

    const dashboard = wrapper.get('a.dashboard-link')
    expect(dashboard.attributes()).toMatchObject({ href: 'https://dash.cloudflare.com/?to=/:account/r2/overview', target: '_blank', rel: 'noopener noreferrer' })
    const docs = wrapper.get('a.docs-link')
    expect(docs.attributes()).toMatchObject({ href: 'https://developers.cloudflare.com/r2/api/tokens/', target: '_blank', rel: 'noopener noreferrer' })
    const steps = wrapper.get('ol.steps').text()
    expect(steps).toContain('Object Read & Write')
    expect(steps).toContain('the buckets social-forge-queue and social-forge-media')
    expect(steps).toContain('Cloudflare shows the secret only once')
  })

  it('saves keys that pass the test, clears the fields, and turns scheduling on', async () => {
    const { posts } = server(status({}), { save: [200, status({ connected: true, source: 'store' })] })
    const wrapper = await open()

    await wrapper.get('input[name="accessKeyId"]').setValue(KEY_ID)
    await wrapper.get('input[name="secretAccessKey"]').setValue(SECRET)
    await wrapper.get('form.keys-form').trigger('submit')
    await flushPromises()

    expect(posts).toEqual([{ url: '/api/credentials', body: { accessKeyId: KEY_ID, secretAccessKey: SECRET } }])
    expect(wrapper.find('[aria-labelledby="connect-title"]').exists()).toBe(false)
    expect(wrapper.get('.mode').text()).toBe('Scheduling on')
    expect(wrapper.get('.keys-toggle').text()).toBe('Keys in the Keychain')
    expect(document.body.innerHTML).not.toContain(SECRET)
    expect(document.body.innerHTML).not.toContain(KEY_ID)
  })

  it('shows why keys were refused, keeps scheduling off and keeps no key on the page', async () => {
    server(status({}), { save: [422, { error: 'R2 refused these keys for the queue bucket social-forge-queue (403): nothing was saved' }] })
    const wrapper = await open()

    await wrapper.get('input[name="accessKeyId"]').setValue(KEY_ID)
    await wrapper.get('input[name="secretAccessKey"]').setValue(SECRET)
    await wrapper.get('form.keys-form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('.keys-form [role="alert"]').text()).toBe('R2 refused these keys for the queue bucket social-forge-queue (403): nothing was saved')
    expect((wrapper.get('input[name="secretAccessKey"]').element as HTMLInputElement).value).toBe('')
    expect((wrapper.get('input[name="accessKeyId"]').element as HTMLInputElement).value).toBe('')
    expect(wrapper.get('.mode').text()).toBe('Scheduling off')
  })

  it('without a credential store, says so and names the environment variables for this session', async () => {
    server(status({ store: { available: false, name: 'Secret Service', reason: 'Secret Service is not running or cannot be reached (PlatformFailure)' } }))
    const wrapper = await open()

    const notice = wrapper.get('[aria-labelledby="connect-title"]')
    expect(notice.get('h2').text()).toBe('Scheduling is off: no credential store')
    expect(notice.text()).toContain('Secret Service is not running or cannot be reached (PlatformFailure)')
    expect(notice.text()).toContain('STUDIO_R2_ACCESS_KEY_ID')
    expect(notice.text()).toContain('STUDIO_R2_SECRET_ACCESS_KEY')
    expect(notice.find('form').exists()).toBe(false)
  })

  it('removes the kept keys after a confirmation, and offers to connect again', async () => {
    const { posts } = server(status({ connected: true, source: 'store' }), { remove: [200, status({})] })
    const wrapper = await open()

    await wrapper.get('.keys-toggle').trigger('click')
    await wrapper.get('.remove-keys').trigger('click')
    expect(posts).toEqual([])
    await wrapper.get('.confirm-remove').trigger('click')
    await flushPromises()

    expect(posts).toEqual([{ url: '/api/credentials/remove', body: {} }])
    expect(wrapper.get('[aria-labelledby="connect-title"] h2').text()).toBe('Scheduling is off: connect the queue')
    expect(wrapper.get('.mode').text()).toBe('Scheduling off')
  })

  it('replaces the kept keys from the same panel', async () => {
    const { posts } = server(status({ connected: true, source: 'store' }), { save: [200, status({ connected: true, source: 'store' })] })
    const wrapper = await open()

    await wrapper.get('.keys-toggle').trigger('click')
    await wrapper.get('.replace-keys').trigger('click')
    await wrapper.get('input[name="accessKeyId"]').setValue(KEY_ID)
    await wrapper.get('input[name="secretAccessKey"]').setValue(SECRET)
    await wrapper.get('form.keys-form').trigger('submit')
    await flushPromises()

    expect(posts).toEqual([{ url: '/api/credentials', body: { accessKeyId: KEY_ID, secretAccessKey: SECRET } }])
    expect(wrapper.find('form.keys-form').exists()).toBe(false)
  })

  it('keys from the environment are shown as this session only, with nothing to replace', async () => {
    server(status({ connected: true, source: 'env' }))
    const wrapper = await open()

    await wrapper.get('.keys-toggle').trigger('click')
    expect(wrapper.get('.keys-toggle').text()).toBe('Keys from the environment')
    expect(wrapper.get('.keys-panel').text()).toContain('this session only')
    expect(wrapper.find('.remove-keys').exists()).toBe(false)
  })

  it('a profile that does not queue on R2 shows nothing about keys', async () => {
    server(status({ r2: false }))
    const wrapper = await open()

    expect(wrapper.find('[aria-labelledby="connect-title"]').exists()).toBe(false)
    expect(wrapper.find('.keys-toggle').exists()).toBe(false)
  })
})
