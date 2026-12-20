import { createHash } from 'node:crypto'

/**
 * A simulated S3 API, as R2 answers it, for the objects of several buckets:
 * path-style URLs `/<bucket>/<key>`, PutObject with `If-Match` and
 * `If-None-Match: *` (412 PreconditionFailed when they fail), GetObject with
 * its ETag (404 NoSuchKey), HeadObject (the same without a body), DeleteObject (204, also for a missing key),
 * ListObjectsV2 (`?list-type=2` with `prefix`, `start-after`, `max-keys`,
 * default 1000, and `continuation-token`; a failure is set on `<bucket>/`).
 * A request without an AWS Signature V4 `Authorization` header gets 403.
 */
export interface StoredObject {
  body: Buffer
  etag: string
  headers: Record<string, string>
}

export interface SeenRequest {
  method: string
  bucket: string
  key: string
  headers: Record<string, string>
  url: string
}

export interface FakeS3 {
  fetch: (request: Request) => Promise<Response>
  objects: Map<string, StoredObject>
  requests: SeenRequest[]
  /** Run once right before the next PutObject of this bucket key is evaluated: another writer's turn. */
  beforePut(bucketKey: string, action: () => Promise<void> | void): void
  /** Answer the next request matching `method` and bucket key with this status. */
  failNext(method: string, bucketKey: string, status: number): void
  object(bucketKey: string): StoredObject | undefined
  text(bucketKey: string): string | undefined
  put(bucketKey: string, body: string): void
  keys(bucket: string): string[]
  /** The keys a ListObjectsV2 page holds at most, unless the request asks for fewer. */
  listPageSize: number
}

const xmlError = (status: number, code: string) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`, {
    status,
    headers: { 'content-type': 'application/xml' },
  })

export function fakeS3(): FakeS3 {
  const objects = new Map<string, StoredObject>()
  const requests: SeenRequest[] = []
  const hooks = new Map<string, () => Promise<void> | void>()
  const failures: { method: string; bucketKey: string; status: number }[] = []
  let listPageSize = 1000

  const store = (bucketKey: string, body: Buffer, headers: Record<string, string> = {}) => {
    const etag = `"${createHash('md5').update(body).digest('hex')}"`
    objects.set(bucketKey, { body, etag, headers })
    return etag
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const [, bucket, ...rest] = url.pathname.split('/')
    const key = rest.map(decodeURIComponent).join('/')
    const bucketKey = `${bucket}/${key}`
    const headers = Object.fromEntries(request.headers.entries())
    requests.push({ method: request.method, bucket, key, headers, url: request.url })
    if (!headers.authorization?.startsWith('AWS4-HMAC-SHA256 ')) return xmlError(403, 'AccessDenied')
    const failure = failures.findIndex((entry) => entry.method === request.method && entry.bucketKey === bucketKey)
    if (failure !== -1) {
      const [{ status }] = failures.splice(failure, 1)
      return xmlError(status, 'InternalError')
    }

    if (request.method === 'GET' && key === '' && url.searchParams.get('list-type') === '2') {
      const prefix = url.searchParams.get('prefix') ?? ''
      const after = url.searchParams.get('continuation-token') ?? url.searchParams.get('start-after') ?? ''
      const max = Number(url.searchParams.get('max-keys') ?? listPageSize)
      const all = [...objects.keys()]
        .filter((entry) => entry.startsWith(`${bucket}/`))
        .map((entry) => entry.slice(bucket.length + 1))
        .filter((entry) => entry.startsWith(prefix) && entry > after)
        .sort()
      const page = all.slice(0, max)
      const truncated = all.length > page.length
      const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
      const body = `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>${bucket}</Name><Prefix>${escape(prefix)}</Prefix><KeyCount>${page.length}</KeyCount><IsTruncated>${truncated}</IsTruncated>${
        truncated ? `<NextContinuationToken>${escape(page[page.length - 1])}</NextContinuationToken>` : ''
      }${page.map((entry) => `<Contents><Key>${escape(entry)}</Key></Contents>`).join('')}</ListBucketResult>`
      return new Response(body, { status: 200, headers: { 'content-type': 'application/xml' } })
    }
    if (request.method === 'GET') {
      const object = objects.get(bucketKey)
      if (!object) return xmlError(404, 'NoSuchKey')
      return new Response(new Uint8Array(object.body), { status: 200, headers: { etag: object.etag, ...object.headers } })
    }
    if (request.method === 'HEAD') {
      const object = objects.get(bucketKey)
      return new Response(null, { status: object ? 200 : 404, headers: object ? { etag: object.etag, ...object.headers } : {} })
    }
    if (request.method === 'DELETE') {
      objects.delete(bucketKey)
      return new Response(null, { status: 204 })
    }
    if (request.method === 'PUT') {
      const body = Buffer.from(await request.arrayBuffer())
      const hook = hooks.get(bucketKey)
      if (hook) {
        hooks.delete(bucketKey)
        await hook()
      }
      const current = objects.get(bucketKey)
      const ifMatch = headers['if-match']
      const ifNoneMatch = headers['if-none-match']
      if (ifMatch !== undefined && (!current || current.etag !== ifMatch)) return xmlError(412, 'PreconditionFailed')
      if (ifNoneMatch === '*' && current) return xmlError(412, 'PreconditionFailed')
      const kept: Record<string, string> = {}
      for (const name of ['content-type', 'cache-control']) if (headers[name] !== undefined) kept[name] = headers[name]
      for (const [name, value] of Object.entries(headers)) if (name.startsWith('x-amz-meta-')) kept[name] = value
      kept['content-length'] = String(body.length)
      const etag = store(bucketKey, body, kept)
      return new Response(null, { status: 200, headers: { etag } })
    }
    return xmlError(405, 'MethodNotAllowed')
  }

  return {
    fetch: handle,
    objects,
    requests,
    beforePut: (bucketKey, action) => void hooks.set(bucketKey, action),
    failNext: (method, bucketKey, status) => void failures.push({ method, bucketKey, status }),
    object: (bucketKey) => objects.get(bucketKey),
    text: (bucketKey) => objects.get(bucketKey)?.body.toString('utf8'),
    put: (bucketKey, body) => void store(bucketKey, Buffer.from(body), { 'content-type': 'application/json' }),
    get listPageSize() {
      return listPageSize
    },
    set listPageSize(size: number) {
      listPageSize = size
    },
    keys: (bucket) => [...objects.keys()].filter((key) => key.startsWith(`${bucket}/`)).map((key) => key.slice(bucket.length + 1)),
  }
}
