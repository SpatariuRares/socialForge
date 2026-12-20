/**
 * Where a profile's R2 access keys are kept between runs: the operating
 * system's credential store (`keyring.ts`), or an in-memory one in tests.
 * Keys never go into a file, a log, an error or an API response.
 */

/** The two halves of an R2 API token. */
export interface R2Keys {
  accessKeyId: string
  secretAccessKey: string
}

export interface CredentialStore {
  /** The store as the owner knows it: Keychain, Credential Manager, Secret Service. */
  name: string
  /** The profile's keys, undefined when none are kept. Throws when the store cannot be read. */
  read(profile: string): Promise<R2Keys | undefined>
  /** Keep the profile's keys, replacing any kept before. */
  save(profile: string, keys: R2Keys): Promise<void>
  /** Forget the profile's keys; nothing kept is not an error. */
  remove(profile: string): Promise<void>
}

/** The credential store of this system, or why there is none (a headless Linux box). */
export type OpenedStore = { available: true; store: CredentialStore } | { available: false; name: string; reason: string }

/** A store that keeps keys in memory: for tests, never for real keys. */
export function memoryCredentialStore(name = 'Test store'): CredentialStore & { kept: Map<string, R2Keys> } {
  const kept = new Map<string, R2Keys>()
  return {
    name,
    kept,
    async read(profile) {
      const keys = kept.get(profile)
      return keys && { ...keys }
    },
    async save(profile, keys) {
      kept.set(profile, { ...keys })
    },
    async remove(profile) {
      kept.delete(profile)
    },
  }
}
