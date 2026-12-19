import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The ReelForge contract pinned in test/contract/ (see test/contract-source.json). */
export const contractDir = fileURLToPath(new URL('./contract/', import.meta.url))
export const exampleContentDir = fileURLToPath(new URL('./contract/example/content/', import.meta.url))

export function readContract<T = any>(file: string): T {
  return JSON.parse(readFileSync(new URL(`./contract/${file}`, import.meta.url), 'utf8'))
}
