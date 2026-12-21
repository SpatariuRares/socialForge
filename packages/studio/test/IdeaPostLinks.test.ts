// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from '../src/App.vue'
import { activeProfile } from '../src/shell/profile'
import { IDEA_STAGES } from '../shared/ideaStages'
import type { IdeaCard, IdeaDetails, IdeaLakeData, PostChoice } from '../shared/ideaLake'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  activeProfile.apiBase = '/api'
  window.history.replaceState(null, '', '/')
  document.body.innerHTML = ''
})

const aria: IdeaCard = { path: 'Modelli/Bozza - Mazda Aria.md', title: 'Mazda Aria', section: 'Modelli', stage: 'Bozza' }
const lake: IdeaLakeData = { configured: true, stages: IDEA_STAGES.map(({ value, label }) => ({ value, label })), sections: ['Modelli'], ideas: [aria], problems: [] }
const details: IdeaDetails = { path: aria.path, title: 'Mazda Aria', section: 'Modelli', stage: 'Bozza', format: 'Reel', source: '', priority: '', hook: '', body: '# Mazda Aria\n', version: 'v1', posts: [] }
const choices: PostChoice[] = [
  { id: 'mazda-aria', name: 'Mazda Aria', date: '2026-12-28' },
  { id: 'mazda-aria-v2', name: 'Mazda Aria, take two', candidate: true },
]

interface Call {
  method: string
  url: string
  body?: unknown
}

/** A fetch that answers the board, the note's reads (the last repeated), the post choices and the link saves. */
function stubFetch(reads: IdeaDetails[], link: (body: { posts: string[] }) => Response) {
  const calls: Call[] = []
  let read = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      calls.push({ method, url, ...(init?.body !== undefined && { body: JSON.parse(String(init.body)) }) })
      if (url === '/api/ideas') return new Response(JSON.stringify(lake))
      if (url === '/api/ideas/post-choices') return new Response(JSON.stringify({ posts: choices }))
      if (url.startsWith('/api/ideas/note') && method === 'GET') return new Response(JSON.stringify(reads[Math.min(read++, reads.length - 1)]))
      if (url === '/api/ideas/links' && method === 'PUT') return link(calls[calls.length - 1].body as { posts: string[] })
      return new Response('{}', { status: 404 })
    }),
  )
  return calls
}

async function openAria() {
  window.history.replaceState(null, '', '/ideas')
  const wrapper = mount(App, { attachTo: document.body })
  await flushPromises()
  await wrapper.get('.idea-card button.idea-open').trigger('click')
  await flushPromises()
  return wrapper
}

const links = (wrapper: Awaited<ReturnType<typeof openAria>>) => wrapper.get('aside.idea-details .idea-posts')
const linkedNames = (wrapper: Awaited<ReturnType<typeof openAria>>) => links(wrapper).findAll('li .post-name').map((item) => item.text())
const linkedAs = (posts: string[], version: string) => new Response(JSON.stringify({ ...details, posts, version }))

describe("an idea's posts", () => {
  it("lists the profile's post folders and candidates to link, and links one with the version read", async () => {
    const calls = stubFetch([details], (body) => linkedAs(body.posts, 'v2'))
    const wrapper = await openAria()

    const options = links(wrapper).findAll('select[name="post"] option').map((option) => option.text())
    expect(options).toEqual(['Choose a post…', 'Mazda Aria · 2026-12-28', 'Mazda Aria, take two · candidate'])
    expect(links(wrapper).text()).toContain('No post linked yet.')

    await links(wrapper).get('select[name="post"]').setValue('mazda-aria')
    await links(wrapper).get('button.link-post').trigger('click')
    await flushPromises()

    expect(calls.find((call) => call.method === 'PUT')).toEqual({ method: 'PUT', url: '/api/ideas/links', body: { path: aria.path, version: 'v1', posts: ['mazda-aria'] } })
    expect(linkedNames(wrapper)).toEqual(['Mazda Aria'])
    expect(links(wrapper).findAll('select[name="post"] option').map((option) => option.text())).toEqual(['Choose a post…', 'Mazda Aria, take two · candidate'])

    // A second link sends the new version and both posts.
    await links(wrapper).get('select[name="post"]').setValue('mazda-aria-v2')
    await links(wrapper).get('button.link-post').trigger('click')
    await flushPromises()
    expect(calls.filter((call) => call.method === 'PUT')[1].body).toEqual({ path: aria.path, version: 'v2', posts: ['mazda-aria', 'mazda-aria-v2'] })
    expect(linkedNames(wrapper)).toEqual(['Mazda Aria', 'Mazda Aria, take two'])
    wrapper.unmount()
  })

  it('removes a link, and shows a linked post that is no longer listed by its id', async () => {
    const calls = stubFetch([{ ...details, posts: ['old-cut', 'mazda-aria'] }], (body) => linkedAs(body.posts, 'v2'))
    const wrapper = await openAria()

    expect(linkedNames(wrapper)).toEqual(['old-cut', 'Mazda Aria'])
    await links(wrapper).get('button[aria-label="Remove the link to Mazda Aria"]').trigger('click')
    await flushPromises()

    expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ path: aria.path, version: 'v1', posts: ['old-cut'] })
    expect(linkedNames(wrapper)).toEqual(['old-cut'])
    wrapper.unmount()
  })

  it('keeps unsaved edits of the fields when a post is linked', async () => {
    stubFetch([details], (body) => linkedAs(body.posts, 'v2'))
    const wrapper = await openAria()

    await wrapper.get('aside.idea-details textarea[name="hook"]').setValue('A new hook')
    await links(wrapper).get('select[name="post"]').setValue('mazda-aria')
    await links(wrapper).get('button.link-post').trigger('click')
    await flushPromises()

    expect((wrapper.get('aside.idea-details textarea[name="hook"]').element as HTMLTextAreaElement).value).toBe('A new hook')
    wrapper.unmount()
  })

  it('says the note changed outside Studio when the link is refused, and reloads the note', async () => {
    const changed: IdeaDetails = { ...details, posts: ['mazda-aria-v2'], version: 'v9' }
    stubFetch([details, changed], () =>
      new Response(JSON.stringify({ code: 'changed-outside-studio', error: 'The note changed outside Studio since it was read: reload it before saving.' }), { status: 409 }),
    )
    const wrapper = await openAria()

    await links(wrapper).get('select[name="post"]').setValue('mazda-aria')
    await links(wrapper).get('button.link-post').trigger('click')
    await flushPromises()

    expect(wrapper.get('aside.idea-details [role="alert"]').text()).toBe('This note changed outside Studio, so the link was not saved. It has been reloaded: link the post again.')
    expect(linkedNames(wrapper)).toEqual(['Mazda Aria, take two'])
    wrapper.unmount()
  })
})
