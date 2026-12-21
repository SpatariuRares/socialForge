/**
 * The part of the private R2 bucket binding the collector uses. The real
 * binding (R2Bucket) satisfies it; tests pass a bucket in memory.
 */
export interface AnalyticsBucket {
  get(key: string): Promise<{ text(): Promise<string> } | null>
  put(key: string, value: string, options?: R2PutOptions): Promise<unknown>
}

/** The text of `key`, or null when the bucket has no such object. */
export async function readText(bucket: AnalyticsBucket, key: string): Promise<string | null> {
  const object = await bucket.get(key)
  return object === null ? null : object.text()
}
