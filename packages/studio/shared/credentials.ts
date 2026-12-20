/** What `GET /api/credentials` says about a profile's R2 keys. It never holds a key. */
export interface CredentialsStatus {
  /** The profile queues on R2, so it needs keys. */
  r2: boolean
  /** Scheduling on R2 has keys. */
  connected: boolean
  /** Where the keys in use come from: environment variables (this session only), the credential store, nowhere. */
  source: 'env' | 'store' | 'none'
  /** The system's credential store (Keychain, Credential Manager, Secret Service), or why it cannot be used. */
  store: { available: boolean; name: string; reason?: string }
  /** The environment variables that give the keys for one session. */
  variables: { accessKeyId: string; secretAccessKey: string }
  buckets?: { queue: string; media: string }
}
