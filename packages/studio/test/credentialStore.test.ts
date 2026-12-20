import { describe, expect, it } from 'vitest'
import { keyringStore, openKeyring } from '../server/credentials/keyring'

const keys = { accessKeyId: 'a'.repeat(32), secretAccessKey: 'b'.repeat(64) }

/** A stand-in for the binding's AsyncEntry: records how it was built, keeps passwords in a map. */
function fakeBinding(fail?: Error) {
  const built: unknown[][] = []
  const passwords = new Map<string, string>()
  class Entry {
    private readonly id: string
    constructor(...args: unknown[]) {
      built.push(args)
      if (fail) throw fail
      this.id = `${args[0]}/${args[1]}`
    }
    async getPassword() {
      return passwords.get(this.id) ?? null
    }
    async setPassword(password: string) {
      passwords.set(this.id, password)
    }
    async deleteCredential() {
      return passwords.delete(this.id)
    }
  }
  return { Entry, built, passwords }
}

describe('the OS credential store binding', () => {
  it('pins every entry to Secret Service on Linux, never the kernel keyring that forgets at reboot', async () => {
    const { Entry, built } = fakeBinding()
    const store = keyringStore(Entry, 'linux')
    await store.save('spati', keys)
    await store.read('spati')
    await store.remove('spati')
    expect(built.length).toBeGreaterThan(0)
    for (const args of built) expect(args[2]).toEqual({ linux: { store: 'secret-service' } })
  })

  it('names the store of each system', () => {
    const { Entry } = fakeBinding()
    expect(keyringStore(Entry, 'darwin').name).toBe('Keychain')
    expect(keyringStore(Entry, 'win32').name).toBe('Credential Manager')
    expect(keyringStore(Entry, 'linux').name).toBe('Secret Service')
  })

  it('keeps one entry per profile, reads it back and removes it', async () => {
    const { Entry, passwords } = fakeBinding()
    const store = keyringStore(Entry, 'darwin')
    await store.save('spati', keys)
    expect([...passwords.keys()]).toEqual(['social-forge-studio/spati:r2'])
    expect(await store.read('spati')).toEqual(keys)
    expect(await store.read('auxio')).toBeUndefined()
    await store.remove('spati')
    expect(await store.read('spati')).toBeUndefined()
  })

  it('says the store is unavailable, with its error code only, when no Secret Service runs', async () => {
    const error = Object.assign(new Error('no secret service on the bus'), { code: 'PlatformFailure' })
    const { Entry } = fakeBinding(error)
    const opened = await openKeyring('linux', async () => ({ AsyncEntry: Entry }))
    expect(opened).toEqual({ available: false, name: 'Secret Service', reason: 'Secret Service is not running or cannot be reached (PlatformFailure)' })
  })

  it('says the store is unavailable when the binding does not load on this system', async () => {
    const opened = await openKeyring('linux', async () => {
      throw new Error('no prebuilt binary')
    })
    expect(opened).toMatchObject({ available: false, name: 'Secret Service' })
  })

  it('opens the store when it answers', async () => {
    const { Entry } = fakeBinding()
    const opened = await openKeyring('darwin', async () => ({ AsyncEntry: Entry }))
    expect(opened).toMatchObject({ available: true, store: { name: 'Keychain' } })
  })
})
