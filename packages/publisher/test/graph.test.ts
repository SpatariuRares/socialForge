import { describe, expect, it, vi } from 'vitest'

import { graphClient, GraphError } from '../src/graph'

// Invented; the shape of a long-lived token does not matter here.
const TOKEN = 'IGexampleToken+/=123'

const answer = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }))

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a failure')
}

describe('the Graph API client', () => {
  it('sends GET parameters and the token in the query, to graph.instagram.com', async () => {
    const fetch = answer(200, { id: '1' })
    const body = await graphClient(TOKEN, fetch).get('/me', { fields: 'id' })
    expect(body).toEqual({ id: '1' })
    const url = new URL(String(fetch.mock.calls[0]![0]))
    expect(url.origin).toBe('https://graph.instagram.com')
    expect(url.searchParams.get('fields')).toBe('id')
    expect(url.searchParams.get('access_token')).toBe(TOKEN)
  })

  it('sends POST parameters and the token in a form body, never in the URL', async () => {
    const fetch = answer(200, { id: '2' })
    await graphClient(TOKEN, fetch).post('/me/media', { caption: 'hello' })
    const [url, init] = fetch.mock.calls[0]!
    expect(String(url)).not.toContain(TOKEN)
    const form = new URLSearchParams(String(init?.body))
    expect(form.get('caption')).toBe('hello')
    expect(form.get('access_token')).toBe(TOKEN)
  })

  it('refreshes the token with grant_type=ig_refresh_token', async () => {
    const fetch = answer(200, { access_token: 'IGnewToken', token_type: 'bearer', expires_in: 5_184_000 })
    expect(await graphClient(TOKEN, fetch).refresh()).toEqual({ token: 'IGnewToken', expiresIn: 5_184_000 })
    const url = new URL(String(fetch.mock.calls[0]![0]))
    expect(url.pathname).toBe('/refresh_access_token')
    expect(url.searchParams.get('grant_type')).toBe('ig_refresh_token')
  })

  it('refuses a refresh answer without a token', async () => {
    const error = await failure(graphClient(TOKEN, answer(200, { expires_in: 10 })).refresh())
    expect(error).toBeInstanceOf(GraphError)
  })

  it('keeps the token out of an API error, raw or URL-encoded', async () => {
    const fetch = answer(400, {
      error: { message: `Invalid token ${TOKEN} (${encodeURIComponent(TOKEN)})`, code: 190, error_subcode: 463 },
    })
    const error = await failure(graphClient(TOKEN, fetch).get('/me'))
    expect(error).toBeInstanceOf(GraphError)
    const text = String((error as Error).message)
    expect(text).toContain('400')
    expect(text).toContain('code 190')
    expect(text).toContain('subcode 463')
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain(encodeURIComponent(TOKEN))
    expect(text).toContain('[token]')
  })

  it('keeps the token out of a network error that quotes the URL', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (url) => {
      throw new TypeError(`fetch failed for ${String(url)}`)
    })
    const error = await failure(graphClient(TOKEN, fetch).get('/me'))
    expect(error).toBeInstanceOf(GraphError)
    expect((error as Error).message).not.toContain(TOKEN)
    expect((error as Error).message).not.toContain(encodeURIComponent(TOKEN))
    expect((error as GraphError).cause).toBeUndefined()
  })

  it('keeps the token out of an answer that is not JSON', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(`<html>${TOKEN}</html>`, { status: 502 }))
    const error = await failure(graphClient(TOKEN, fetch).get('/me'))
    expect((error as Error).message).toContain('502')
    expect((error as Error).message).not.toContain(TOKEN)
  })

  it('never sends the token to another host, even on a link Meta returned', async () => {
    const fetch = answer(200, {})
    const error = await failure(graphClient(TOKEN, fetch).get('https://example.org/next?after=x'))
    expect(error).toBeInstanceOf(GraphError)
    expect(fetch).not.toHaveBeenCalled()
  })
})
