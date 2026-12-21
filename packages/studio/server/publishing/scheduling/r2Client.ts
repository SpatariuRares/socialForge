/**
 * The R2 S3 API client the queue store and the queue source share: requests
 * signed with AWS Signature V4 (aws4fetch) to the public and private buckets.
 * The secret signs the requests; it is never sent, logged or put in an error,
 * and neither is the access key id.
 */
import { AwsClient } from 'aws4fetch'
import type { R2Config, R2StoreOptions } from './r2Store'

export type Bucket = 'public' | 'private'

export interface R2Client {
  /** The name of a bucket, as errors and problems name it. */
  name(bucket: Bucket): string
  request(bucket: Bucket, key: string, init: { method: string; headers?: Record<string, string>; body?: Uint8Array }): Promise<Response>
  /** The error of a response that is not ok: method, bucket, key, status and S3 error code, nothing else. */
  failure(response: Response, method: string, bucket: Bucket, key: string): Promise<Error>
  /** The text and ETag of an object, undefined when it does not exist. */
  get(bucket: Bucket, key: string): Promise<{ text: string; etag: string } | undefined>
  /** The keys under `prefix` that sort after `startAfter`, in key order (ListObjectsV2). */
  list(bucket: Bucket, prefix: string, startAfter?: string): Promise<string[]>
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescapeXml = (text: string) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => XML_ENTITIES[name])

export function r2Client(config: R2Config, options: R2StoreOptions = {}): R2Client {
  const send = options.fetch ?? ((request: Request) => fetch(request))
  const aws = new AwsClient({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, service: 's3', region: 'auto' })
  const endpoint = (jurisdiction?: string) => `https://${config.accountId}.${jurisdiction ? `${jurisdiction}.` : ''}r2.cloudflarestorage.com`
  const buckets = {
    public: { name: config.publicBucket, endpoint: endpoint(config.publicJurisdiction) },
    private: { name: config.privateBucket, endpoint: endpoint(config.privateJurisdiction) },
  }

  /** A message that names neither credential nor a request signature. */
  const redact = (message: string) =>
    [config.secretAccessKey, config.accessKeyId]
      .filter((value) => value !== '')
      .reduce((text, value) => text.split(value).join('[redacted]'), message)
      .replace(/Signature=[0-9a-f]+/gi, 'Signature=[redacted]')

  async function sendSigned(url: string, init: RequestInit, what: string): Promise<Response> {
    const signed = await aws.sign(url, init)
    try {
      return await send(signed)
    } catch (error) {
      // Only the cause's message, redacted: the request it may carry holds the signed headers.
      throw new Error(redact(`R2 ${what} failed: ${(error as Error).message}`))
    }
  }

  const client: R2Client = {
    name: (bucket) => buckets[bucket].name,

    request(bucket, key, init) {
      const { name, endpoint: base } = buckets[bucket]
      const path = key.split('/').map(encodeURIComponent).join('/')
      return sendSigned(`${base}/${encodeURIComponent(name)}/${path}`, init as RequestInit, `${init.method} ${name}/${key}`)
    },

    async failure(response, method, bucket, key) {
      const code = /<Code>([^<]*)<\/Code>/.exec(await response.text().catch(() => ''))?.[1]
      return new Error(redact(`R2 ${method} ${buckets[bucket].name}/${key} failed: ${response.status}${code ? ` ${code}` : ''}`))
    },

    async get(bucket, key) {
      const response = await client.request(bucket, key, { method: 'GET' })
      if (response.status === 404) {
        await response.body?.cancel()
        return undefined
      }
      if (!response.ok) throw await client.failure(response, 'GET', bucket, key)
      const etag = response.headers.get('etag')
      if (!etag) throw new Error(`R2 GET ${buckets[bucket].name}/${key} answered without an ETag`)
      // R2 weakens the ETag of a body it compresses (W/"<md5>"); If-Match compares strong ETags, so the weak mark is dropped.
      return { text: await response.text(), etag: etag.replace(/^W\//, '') }
    },

    async list(bucket, prefix, startAfter) {
      const { name, endpoint: base } = buckets[bucket]
      const keys: string[] = []
      let token: string | undefined
      do {
        const query = new URLSearchParams({ 'list-type': '2', prefix })
        if (startAfter !== undefined) query.set('start-after', startAfter)
        if (token !== undefined) query.set('continuation-token', token)
        const response = await sendSigned(`${base}/${encodeURIComponent(name)}?${query}`, { method: 'GET' }, `LIST ${name}/${prefix}`)
        if (!response.ok) throw await client.failure(response, 'LIST', bucket, prefix)
        const xml = await response.text()
        for (const match of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) keys.push(unescapeXml(match[1]))
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
          ? /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1]
          : undefined
        if (token !== undefined) token = unescapeXml(token)
      } while (token !== undefined)
      return keys.sort()
    },
  }
  return client
}
