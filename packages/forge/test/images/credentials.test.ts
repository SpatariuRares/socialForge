// The keys of the Providers: the credential store through an injected binding (a fake AsyncEntry,
// never the real keychain: test/setup.ts also makes the real binding throw), then the environment,
// then the .env.local and .env files of the project root and of the main checkout of its git
// repository.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { account, memoryStore, noStore, openKeyring, SERVICE, secret, storeName, systemKeys, type Binding, type EntryClass } from '../../src/images/credentials.ts'

/** A fake binding: entries in `held` by "service/account", every call kept in `calls`; `fail`
 * makes every call throw that error. */
function fakeBinding(held = new Map<string, string>(), fail: unknown = null): { load: Binding; calls: Array<[string, string, string, unknown]> } {
  const calls: Array<[string, string, string, unknown]> = []
  class AsyncEntry {
    readonly service: string
    readonly user: string
    readonly options?: unknown
    constructor(
      service: string,
      user: string,
      options?: unknown,
    ) {
      this.service = service
      this.user = user
      this.options = options
    }
    async getPassword() {
      calls.push(['get', this.service, this.user, this.options])
      if (fail) throw fail
      return held.get(`${this.service}/${this.user}`) ?? null
    }
    async setPassword(password: string) {
      calls.push(['set', this.service, this.user, this.options])
      if (fail) throw fail
      held.set(`${this.service}/${this.user}`, password)
    }
    async deleteCredential() {
      calls.push(['delete', this.service, this.user, this.options])
      if (fail) throw fail
      return held.delete(`${this.service}/${this.user}`)
    }
  }
  return { load: async () => ({ AsyncEntry: AsyncEntry as unknown as EntryClass }), calls }
}

describe('the credential store', () => {
  it('is named as its owner knows it', () => {
    expect(storeName('darwin')).toBe('Keychain')
    expect(storeName('win32')).toBe('Credential Manager')
    expect(storeName('linux')).toBe('Secret Service')
    expect(storeName('freebsd')).toBe('credential store')
  })

  it('opens with one read of the check entry, pinned to Secret Service on Linux', async () => {
    const { load, calls } = fakeBinding()
    const opened = await openKeyring('linux', load)
    expect(opened.available).toBe(true)
    expect(calls).toEqual([['get', SERVICE, 'media-gen:check', { linux: { store: 'secret-service' } }]])
  })

  it('keeps a key as the JSON {"key": …} under service social-forge-media-gen, account <variable>:<kind>', async () => {
    const held = new Map<string, string>()
    const { load } = fakeBinding(held)
    const opened = await openKeyring('darwin', load)
    if (!opened.available) throw new Error('not available')
    expect(opened.store.name).toBe('Keychain')
    await opened.store.save('ELEVENLABS_API_KEY', 'speech', 'el-1')
    expect(held.get(`${SERVICE}/ELEVENLABS_API_KEY:speech`)).toBe('{"key":"el-1"}')
    expect(await opened.store.read('ELEVENLABS_API_KEY', 'speech')).toBe('el-1')
    expect(await opened.store.read('ELEVENLABS_API_KEY', 'images')).toBeUndefined()
    await opened.store.remove('ELEVENLABS_API_KEY', 'speech')
    expect(held.size).toBe(0)
    expect(account('IMAGES_API_KEY', 'images')).toBe('IMAGES_API_KEY:images')
  })

  it('reads a value that is not its JSON as no key', async () => {
    const held = new Map([[`${SERVICE}/X:speech`, 'plain text']])
    const opened = await openKeyring('darwin', fakeBinding(held).load)
    if (!opened.available) throw new Error('not available')
    expect(await opened.store.read('X', 'speech')).toBeUndefined()
  })

  it('is unavailable with the reason from the error code only, never its message', async () => {
    const denied = await openKeyring('darwin', fakeBinding(new Map(), Object.assign(new Error('secret detail'), { code: 'NoStorageAccess' })).load)
    expect(denied).toEqual({ available: false, name: 'Keychain', reason: 'Keychain is locked or forge-media-gen was denied access (NoStorageAccess)' })
    const down = await openKeyring('linux', fakeBinding(new Map(), Object.assign(new Error('dbus: secret detail'), { code: 'PlatformFailure' })).load)
    expect(down).toEqual({ available: false, name: 'Secret Service', reason: 'Secret Service is not running or cannot be reached (PlatformFailure)' })
    const unknown = await openKeyring('linux', fakeBinding(new Map(), new Error('no code')).load)
    expect(unknown).toEqual({ available: false, name: 'Secret Service', reason: 'Secret Service cannot be used on this system' })
    const missing = await openKeyring('linux', async () => {
      throw new Error('cannot load the binding')
    })
    expect(missing.available).toBe(false)
  })

  it('is opened once by the system keys, when first needed', async () => {
    let opened = 0
    const keys = systemKeys({}, async () => (opened++, noStore('darwin')))
    expect(opened).toBe(0)
    await keys.store()
    await keys.store()
    expect(opened).toBe(1)
  })
})

describe('secret', () => {
  let tmp: string
  let root: string
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'media-gen-keys-')))
    root = join(tmp, 'project')
    mkdirSync(root)
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  const keys = (store = noStore('darwin'), env: Record<string, string> = {}) => ({ store: async () => store, env })

  it('takes the key of the store first', async () => {
    writeFileSync(join(root, '.env.local'), 'K=from-file\n')
    const store = memoryStore({ 'K:speech': 'from-store' })
    expect(await secret('K', 'speech', root, keys(store, { K: 'from-env' }))).toEqual({ key: 'from-store' })
  })

  it('then the environment, then .env.local, then .env', async () => {
    const store = memoryStore({ 'K:images': 'other kind' })
    writeFileSync(join(root, '.env'), 'K=from-env-file\n')
    expect(await secret('K', 'speech', root, keys(store))).toEqual({ key: 'from-env-file' })
    writeFileSync(join(root, '.env.local'), 'OTHER=1\nK = no\nK="from-local" \n')
    expect(await secret('K', 'speech', root, keys(store))).toEqual({ key: 'from-local' })
    expect(await secret('K', 'speech', root, keys(store, { K: 'from-env' }))).toEqual({ key: 'from-env' })
    // An empty variable is no key: the files are read.
    expect(await secret('K', 'speech', root, keys(store, { K: '' }))).toEqual({ key: 'from-local' })
  })

  it('goes on with the environment when the store stops answering', async () => {
    const broken = { available: true as const, store: { name: 'Keychain', read: async () => Promise.reject(new Error('gone')), save: async () => {}, remove: async () => false } }
    expect(await secret('K', 'speech', root, keys(broken, { K: 'from-env' }))).toEqual({ key: 'from-env' })
  })

  it('from a worktree, reads the .env files of the main checkout', async () => {
    const main = join(tmp, 'main')
    const worktree = join(tmp, 'worktree')
    const git = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']
    execFileSync('git', [...git, 'init', '-q', main])
    execFileSync('git', [...git, '-C', main, 'commit', '-q', '--allow-empty', '-m', 'start'])
    execFileSync('git', [...git, '-C', main, 'worktree', 'add', '-q', worktree])
    writeFileSync(join(main, '.env'), 'K=from-the-main-checkout\n')
    expect(await secret('K', 'speech', worktree, keys())).toEqual({ key: 'from-the-main-checkout' })
  })

  it('names where it looked when the key is nowhere, with and without a store', async () => {
    expect(await secret('K', 'speech', root, keys())).toEqual({ key: null, missing: `K is missing from the environment and from the .env files of ${root}` })
    expect(await secret('K', 'speech', root, keys(memoryStore()))).toEqual({
      key: null,
      missing: `K is missing from the Keychain (social-forge-media-gen, K:speech), from the environment and from the .env files of ${root}`,
    })
  })
})
