import { describe, expect, it } from 'vitest'
import { r2ConfigFromEnv } from '../server/publishing/scheduling/r2Store'
import { queueStoreFromConfig } from '../server/publishing/scheduling/chooseStore'
import { fakeS3 } from './fakeS3'

const SECRET = 'test-secret-access-key-0123456789abcdef'
const env = {
  STUDIO_R2_ACCOUNT_ID: 'testaccount',
  STUDIO_R2_ACCESS_KEY_ID: 'test-access-key-id',
  STUDIO_R2_SECRET_ACCESS_KEY: SECRET,
  STUDIO_R2_PUBLIC_BUCKET: 'media',
  STUDIO_R2_PRIVATE_BUCKET: 'queue',
  STUDIO_R2_PUBLIC_URL: 'https://media.example.org/',
}

describe('r2ConfigFromEnv', () => {
  it('reads the R2 store from STUDIO_R2_* variables', () => {
    expect(r2ConfigFromEnv({ ...env, STUDIO_R2_PRIVATE_JURISDICTION: ' eu ' })).toEqual({
      accountId: 'testaccount',
      accessKeyId: 'test-access-key-id',
      secretAccessKey: SECRET,
      publicBucket: 'media',
      privateBucket: 'queue',
      publicUrl: 'https://media.example.org',
      privateJurisdiction: 'eu',
    })
  })

  it('has no R2 store when none of them is set', () => {
    expect(r2ConfigFromEnv({ STUDIO_QUEUE: '/queue', STUDIO_R2_PUBLIC_BUCKET: ' ' })).toBeUndefined()
  })

  it('names the missing variables, and never the secret', () => {
    const { STUDIO_R2_PUBLIC_BUCKET: _bucket, STUDIO_R2_ACCOUNT_ID: _account, ...partial } = env
    expect(() => r2ConfigFromEnv(partial)).toThrow('R2 queue store: set STUDIO_R2_ACCOUNT_ID, STUDIO_R2_PUBLIC_BUCKET too')
    const error = (() => {
      try {
        r2ConfigFromEnv(partial)
      } catch (caught) {
        return caught as Error
      }
    })()
    expect(`${error?.message} ${error?.stack}`).not.toContain(SECRET)
  })

  it('refuses a public URL that is not https', () => {
    expect(() => r2ConfigFromEnv({ ...env, STUDIO_R2_PUBLIC_URL: 'media.example.org' })).toThrow(/STUDIO_R2_PUBLIC_URL/)
  })
})

describe('queueStoreFromConfig', () => {
  it('uses R2 when it is configured, even with a local queue folder', async () => {
    const s3 = fakeS3()
    const chosen = queueStoreFromConfig({ r2: r2ConfigFromEnv(env), queueDir: '/queue' }, { fetch: s3.fetch })
    expect(chosen?.where).toBe('the R2 bucket queue')
    await chosen?.store.readManifest()
    expect(s3.requests[0].url).toBe('https://testaccount.r2.cloudflarestorage.com/queue/manifest.json')
  })

  it('uses the local STUDIO_QUEUE folder otherwise, and nothing without either', () => {
    expect(queueStoreFromConfig({ queueDir: '/queue' })?.where).toBe('the local queue folder /queue')
    expect(queueStoreFromConfig({})).toBeUndefined()
  })
})
