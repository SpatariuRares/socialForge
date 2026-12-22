// The golden cases of contracts/media, written by ReelForge (golden/generate.py).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { GoldenNumber } from '../../../../contracts/media/golden.ts'

export const GOLDEN = fileURLToPath(new URL('../../../../contracts/media/golden/', import.meta.url))

/** A golden number: JSON has no infinities, the generator writes them as strings. */
export function number(value: GoldenNumber): number {
  if (value === '-inf') return -Infinity
  if (value === 'inf') return Infinity
  return value
}

export function golden<T>(name: string): T {
  return JSON.parse(readFileSync(GOLDEN + name, 'utf8')) as T
}
