/**
 * The operating system's credential store through `@napi-rs/keyring`:
 * Keychain on macOS, Credential Manager on Windows, Secret Service
 * (libsecret, GNOME Keyring, KWallet) on Linux. One entry per profile,
 * service `social-forge-studio`, account `<profile>:r2`, holding both keys
 * as one JSON value so a save or a removal never half-happens.
 *
 * On Linux every entry is pinned to Secret Service: by default the binding
 * falls back, silently, to the kernel keyring, which lives in memory and
 * forgets the keys at reboot. Pinned, a box without Secret Service throws,
 * and Studio says so and reads the keys from the environment instead.
 */
import type { CredentialStore, OpenedStore, R2Keys } from './store'

export const SERVICE = 'social-forge-studio'
const ENTRY_OPTIONS = { linux: { store: 'secret-service' as const } }

interface Entry {
  getPassword(): Promise<string | null>
  setPassword(password: string): Promise<void>
  deleteCredential(): Promise<boolean>
}
type EntryClass = new (service: string, username: string, options?: typeof ENTRY_OPTIONS) => Entry

/** The name of the credential store of a system, as its owner knows it. */
export function storeName(platform: NodeJS.Platform): string {
  if (platform === 'darwin') return 'Keychain'
  if (platform === 'win32') return 'Credential Manager'
  if (platform === 'linux') return 'Secret Service'
  return 'credential store'
}

export function keyringStore(Entry: EntryClass, platform: NodeJS.Platform = process.platform): CredentialStore {
  const entry = (profile: string) => new Entry(SERVICE, `${profile}:r2`, ENTRY_OPTIONS)
  return {
    name: storeName(platform),
    async read(profile) {
      const text = await entry(profile).getPassword()
      if (text === null) return undefined
      try {
        const value = JSON.parse(text) as Partial<R2Keys>
        if (typeof value.accessKeyId === 'string' && typeof value.secretAccessKey === 'string') {
          return { accessKeyId: value.accessKeyId, secretAccessKey: value.secretAccessKey }
        }
      } catch {
        // Not ours: treated as no keys.
      }
      return undefined
    },
    async save(profile, keys) {
      await entry(profile).setPassword(JSON.stringify({ accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey }))
    },
    async remove(profile) {
      await entry(profile).deleteCredential()
    },
  }
}

/** Why the store cannot be used, from the binding's error code only (its message is not ours to show). */
function unavailableReason(name: string, error: unknown): string {
  const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : undefined
  if (code === 'NoStorageAccess') return `${name} is locked or Studio was denied access (${code})`
  if (code) return `${name} is not running or cannot be reached (${code})`
  return `${name} cannot be used on this system`
}

const loadBinding = async () => (await import('@napi-rs/keyring')) as unknown as { AsyncEntry: EntryClass }

/**
 * The credential store of this system, checked with one read of an entry
 * that never holds anything. Unavailable when the binding does not load or
 * the store does not answer.
 */
export async function openKeyring(platform: NodeJS.Platform = process.platform, load = loadBinding): Promise<OpenedStore> {
  const name = storeName(platform)
  try {
    const { AsyncEntry } = await load()
    await new AsyncEntry(SERVICE, 'studio:check', ENTRY_OPTIONS).getPassword()
    return { available: true, store: keyringStore(AsyncEntry, platform) }
  } catch (error) {
    return { available: false, name, reason: unavailableReason(name, error) }
  }
}
