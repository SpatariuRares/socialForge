// `key set` and `key delete`: the library functions Studio calls and the command line around them,
// on a store in memory (never the real keychain). The key is never printed.
import { describe, expect, it } from 'vitest'
import { main } from '../../src/reel/cli.ts'
import { deleteKey, memoryStore, noStore, setKey, type OpenedStore } from '../../src/images/credentials.ts'

const SECRET = 'sk-test-0123456789'

async function cli(argv: string[], store: OpenedStore, stdin = '') {
  let stdout = ''
  let stderr = ''
  const code = await main(argv, { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t) }, { cwd: '/nowhere', keyStore: async () => store, stdin: async () => stdin })
  return { code, stdout, stderr }
}

describe('setKey and deleteKey', () => {
  it('saves the key under <variable>:<kind> and drops the trailing line break', async () => {
    const store = memoryStore()
    const line = await setKey('ELEVENLABS_API_KEY', 'speech', SECRET + '\n', async () => store)
    expect(store.keys.get('ELEVENLABS_API_KEY:speech')).toBe(SECRET)
    expect(line).toBe('ELEVENLABS_API_KEY for speech saved in the Keychain (social-forge-media-gen, ELEVENLABS_API_KEY:speech)')
  })

  it('replaces a key already there', async () => {
    const store = memoryStore({ 'K:images': 'old' })
    await setKey('K', 'images', 'new', async () => store)
    expect(store.keys.get('K:images')).toBe('new')
  })

  it('stops on an empty key, a key with a line break inside, a bad variable or kind', async () => {
    const store = memoryStore()
    const open = async () => store
    await expect(setKey('K', 'speech', '\n', open)).rejects.toThrow('no key was given for K: pass it on standard input')
    await expect(setKey('K', 'speech', 'a\nb', open)).rejects.toThrow('the key for K holds a line break: pass one key on one line')
    await expect(setKey('1K', 'speech', SECRET, open)).rejects.toThrow('"1K" is not the name of an environment variable')
    await expect(setKey('K', 'video', SECRET, open)).rejects.toThrow('unknown kind "video": choose one of images, speech, transcription')
    expect(store.keys.size).toBe(0)
  })

  it('says whether there was a key to remove', async () => {
    const store = memoryStore({ 'K:speech': SECRET })
    expect(await deleteKey('K', 'speech', async () => store)).toBe('K for speech removed from the Keychain (social-forge-media-gen, K:speech)')
    expect(store.keys.size).toBe(0)
    expect(await deleteKey('K', 'speech', async () => store)).toBe('the Keychain holds no K for speech (social-forge-media-gen, K:speech)')
  })

  it('stops when the store cannot be used', async () => {
    await expect(setKey('K', 'speech', SECRET, async () => noStore('darwin', 'locked'))).rejects.toThrow('the credential store cannot be used: Keychain: locked')
  })

  it('names only the error code when the store refuses a write', async () => {
    const refusing: OpenedStore = {
      available: true,
      store: {
        name: 'Keychain',
        read: async () => undefined,
        save: async () => Promise.reject(Object.assign(new Error(`could not write ${SECRET}`), { code: 'NoStorageAccess' })),
        remove: async () => false,
      },
    }
    const error = await setKey('K', 'speech', SECRET, async () => refusing).catch((e: Error) => e)
    expect(String(error)).toContain('the Keychain refused the change (NoStorageAccess)')
    expect(String(error)).not.toContain(SECRET)
  })
})

describe('forge-media-gen key', () => {
  it('set reads the key from standard input, needs no project and never prints it', async () => {
    const store = memoryStore()
    const run = await cli(['key', 'set', 'IMAGES_API_KEY', 'images'], store, SECRET + '\n')
    expect(run).toEqual({ code: 0, stdout: 'IMAGES_API_KEY for images saved in the Keychain (social-forge-media-gen, IMAGES_API_KEY:images)\n', stderr: '' })
    expect(store.keys.get('IMAGES_API_KEY:images')).toBe(SECRET)
  })

  it('delete removes it', async () => {
    const store = memoryStore({ 'IMAGES_API_KEY:images': SECRET })
    const run = await cli(['key', 'delete', 'IMAGES_API_KEY', 'images'], store)
    expect(run.code).toBe(0)
    expect(store.keys.size).toBe(0)
  })

  it('a key on the command line or a wrong form is a usage error', async () => {
    const store = memoryStore()
    for (const argv of [['key', 'set', 'K', 'speech', SECRET], ['key'], ['key', 'show', 'K', 'speech'], ['key', 'delete', 'K']]) {
      const run = await cli(argv, store)
      expect(run.code).toBe(2)
      expect(run.stderr).toContain('forge-media-gen key set <VARIABLE> <kind>')
      expect(run.stdout + run.stderr).not.toContain(SECRET)
    }
    expect(store.keys.size).toBe(0)
  })

  it('an error is one line with exit 1', async () => {
    const run = await cli(['key', 'set', 'K', 'video'], memoryStore(), SECRET)
    expect(run).toEqual({ code: 1, stdout: '', stderr: 'unknown kind "video": choose one of images, speech, transcription\n' })
  })
})
