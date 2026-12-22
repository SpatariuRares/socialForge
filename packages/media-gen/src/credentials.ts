/**
 * The keys of the Providers, from the operating system's credential store through
 * `@napi-rs/keyring` (Keychain on macOS, Credential Manager on Windows, Secret Service on Linux),
 * as packages/studio keeps its R2 keys: service `social-forge-media-gen`, one entry per variable
 * and kind of work, account `<variable>:<kind>` (`ELEVENLABS_API_KEY:speech`,
 * `IMAGES_API_KEY:images`), its value the JSON string `{"key": "…"}`.
 *
 * A key is looked up in that store first; then, as ReelForge did, in the environment variable of
 * that name and in the `.env.local` and `.env` files of the project root and of the main checkout
 * of its git repository. It is never written to a project file and never printed: every message
 * names only the variable.
 *
 * On Linux every entry is pinned to Secret Service: by default the binding falls back, silently,
 * to the kernel keyring, which forgets the keys at reboot. Pinned, a box without Secret Service
 * throws, and the lookup goes on with the environment.
 */

import { spawnSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { py, pypath } from '@social-forge/project'
import { MediaGenError } from './errors.ts'

export const SERVICE = 'social-forge-media-gen'
const ENTRY_OPTIONS = { linux: { store: 'secret-service' as const } }
/** The account of the entry read to open the store: it never holds anything. */
const CHECK = 'media-gen:check'

interface Entry {
  getPassword(): Promise<string | null | undefined>
  setPassword(password: string): Promise<void>
  deleteCredential(): Promise<boolean>
}
export type EntryClass = new (service: string, username: string, options?: typeof ENTRY_OPTIONS) => Entry
export type Binding = () => Promise<{ AsyncEntry: EntryClass }>

/** The keys of the credential store, by variable and kind of work. */
export interface KeyStore {
  name: string
  read(variable: string, kind: string): Promise<string | undefined>
  save(variable: string, kind: string, key: string): Promise<void>
  /** Whether there was a key to remove. */
  remove(variable: string, kind: string): Promise<boolean>
}

export type OpenedStore = { available: true; store: KeyStore } | { available: false; name: string; reason: string }

/** The account of the key in `variable` for the Providers of `kind`. */
export const account = (variable: string, kind: string): string => `${variable}:${kind}`

/** The name of the credential store of a system, as its owner knows it. */
export function storeName(platform: NodeJS.Platform): string {
  if (platform === 'darwin') return 'Keychain'
  if (platform === 'win32') return 'Credential Manager'
  if (platform === 'linux') return 'Secret Service'
  return 'credential store'
}

export function keyringStore(Entry: EntryClass, platform: NodeJS.Platform = process.platform): KeyStore {
  const entry = (variable: string, kind: string) => new Entry(SERVICE, account(variable, kind), ENTRY_OPTIONS)
  return {
    name: storeName(platform),
    async read(variable, kind) {
      const text = await entry(variable, kind).getPassword()
      if (text === null || text === undefined) return undefined
      try {
        const value = JSON.parse(text) as { key?: unknown }
        if (typeof value.key === 'string' && value.key) return value.key
      } catch {
        // Not ours: treated as no key.
      }
      return undefined
    },
    async save(variable, kind, key) {
      await entry(variable, kind).setPassword(JSON.stringify({ key }))
    },
    async remove(variable, kind) {
      return await entry(variable, kind).deleteCredential()
    },
  }
}

/** Why the store cannot be used, from the binding's error code only (its message is not ours to show). */
function unavailableReason(name: string, error: unknown): string {
  const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : undefined
  if (code === 'NoStorageAccess') return `${name} is locked or forge-media-gen was denied access (${code})`
  if (code) return `${name} is not running or cannot be reached (${code})`
  return `${name} cannot be used on this system`
}

const loadBinding: Binding = async () => (await import('@napi-rs/keyring')) as unknown as { AsyncEntry: EntryClass }

/** The credential store of this system, checked with one read of an entry that never holds
 * anything. Unavailable when the binding does not load or the store does not answer. */
export async function openKeyring(platform: NodeJS.Platform = process.platform, load: Binding = loadBinding): Promise<OpenedStore> {
  const name = storeName(platform)
  try {
    const { AsyncEntry } = await load()
    await new AsyncEntry(SERVICE, CHECK, ENTRY_OPTIONS).getPassword()
    return { available: true, store: keyringStore(AsyncEntry, platform) }
  } catch (error) {
    return { available: false, name, reason: unavailableReason(name, error) }
  }
}

/** A store that is not there, for the tests and for a command run with the store turned off. */
export function noStore(platform: NodeJS.Platform = process.platform, reason = 'it is not used here'): OpenedStore {
  const name = storeName(platform)
  return { available: false, name, reason: `${name}: ${reason}` }
}

/** A store in memory, for tests: its keys by account. */
export function memoryStore(keys: Record<string, string> = {}, name = 'Keychain'): OpenedStore & { keys: Map<string, string> } {
  const held = new Map(Object.entries(keys))
  const store: KeyStore = {
    name,
    async read(variable, kind) {
      return held.get(account(variable, kind))
    },
    async save(variable, kind, key) {
      held.set(account(variable, kind), key)
    },
    async remove(variable, kind) {
      return held.delete(account(variable, kind))
    },
  }
  return { available: true, store, keys: held }
}

/** Where a key is looked up: the credential store (opened once, when first needed) and the
 * environment. */
export interface Keys {
  store: () => Promise<OpenedStore>
  env: NodeJS.ProcessEnv
}

/** The keys of the system: its credential store, then the environment. */
export function systemKeys(env: NodeJS.ProcessEnv = process.env, open: () => Promise<OpenedStore> = () => openKeyring()): Keys {
  let opened: Promise<OpenedStore> | null = null
  return { env, store: () => (opened ??= open()) }
}

/** What a lookup found: the key, or the line that says where it was looked for. */
export type Found = { key: string } | { key: null; missing: string }

/** The key in `variable` for the Providers of `kind`: from the credential store, else from the
 * environment, else from `.env.local` or `.env` in the project `root`, then in the main checkout
 * of its git repository; when it is nowhere, the words that say so («… is missing from …»). */
export async function secret(variable: string, kind: string, root: string, keys: Keys): Promise<Found> {
  const opened = await keys.store()
  if (opened.available) {
    try {
      const key = await opened.store.read(variable, kind)
      if (key) return { key }
    } catch {
      // A store that stops answering: the lookup goes on with the environment.
    }
  }
  const env = keys.env[variable]
  if (env) return { key: env }
  for (const folder of envFolders(root)) {
    for (const file of [pypath.join(folder, '.env.local'), pypath.join(folder, '.env')]) {
      if (!isFile(file)) continue
      for (const line of py.splitlines(readFileSync(file, 'utf8'))) {
        if (!line.startsWith(variable + '=')) continue
        const value = stripQuotes(line.slice(variable.length + 1).trim())
        if (value) return { key: value }
      }
    }
  }
  const where = opened.available
    ? `from the ${opened.store.name} (${SERVICE}, ${account(variable, kind)}), from the environment and from the .env files of ${root}`
    : `from the environment and from the .env files of ${root}`
  return { key: null, missing: `${variable} is missing ${where}` }
}

/** str.strip("\"'"). */
function stripQuotes(text: string): string {
  return text.replace(/^["']+/, '').replace(/["']+$/, '')
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** The project root and the main checkout of its git repository (also from a worktree). */
export function envFolders(root: string): string[] {
  const folders = [root]
  const done = spawnSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  })
  const common = done.status === 0 ? done.stdout.trim() : ''
  if (common) {
    const main = pypath.parent(common)
    if (!folders.includes(main)) folders.push(main)
  }
  return folders
}

/** The kinds of work a key is kept for: the second half of its account. */
export const KEY_KINDS = ['images', 'speech', 'transcription']
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Stops with one line when `variable` or `kind` cannot name an entry. */
function checkAccount(variable: string, kind: string): void {
  if (!VARIABLE.test(variable)) throw new MediaGenError(`${JSON.stringify(variable)} is not the name of an environment variable (letters, digits and _)`)
  if (!KEY_KINDS.includes(kind)) throw new MediaGenError(`unknown kind ${JSON.stringify(kind)}: choose one of ${KEY_KINDS.join(', ')}`)
}

/** The store, or the line that says why it cannot be used. */
function usable(opened: OpenedStore): KeyStore {
  if (!opened.available) throw new MediaGenError(`the credential store cannot be used: ${opened.reason}`)
  return opened.store
}

/** Why a write to the store failed, from the binding's error code only: its message could hold
 * what was being written. */
function writeFailure(store: KeyStore, error: unknown): MediaGenError {
  const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : undefined
  return new MediaGenError(`the ${store.name} refused the change${code ? ` (${code})` : ''}`)
}

/** Saves `key` for `variable` and `kind` in the credential store (service SERVICE, account
 * `<variable>:<kind>`), in place of the one already there. The key is never printed: the line
 * returned names only the entry. A trailing line break (a key piped from a file or typed and
 * ended with Enter) is dropped; an empty key or one with a line break inside stops. */
export async function setKey(variable: string, kind: string, key: string, open: () => Promise<OpenedStore> = () => openKeyring()): Promise<string> {
  checkAccount(variable, kind)
  const value = key.replace(/\r?\n$/, '')
  if (!value.trim()) throw new MediaGenError(`no key was given for ${variable}: pass it on standard input`)
  if (/[\r\n]/.test(value)) throw new MediaGenError(`the key for ${variable} holds a line break: pass one key on one line`)
  const store = usable(await open())
  try {
    await store.save(variable, kind, value)
  } catch (error) {
    throw writeFailure(store, error)
  }
  return `${variable} for ${kind} saved in the ${store.name} (${SERVICE}, ${account(variable, kind)})`
}

/** Removes the key of `variable` and `kind` from the credential store; the line says whether
 * there was one. The environment and the .env files are not touched. */
export async function deleteKey(variable: string, kind: string, open: () => Promise<OpenedStore> = () => openKeyring()): Promise<string> {
  checkAccount(variable, kind)
  const store = usable(await open())
  let removed: boolean
  try {
    removed = await store.remove(variable, kind)
  } catch (error) {
    throw writeFailure(store, error)
  }
  const entry = `(${SERVICE}, ${account(variable, kind)})`
  return removed ? `${variable} for ${kind} removed from the ${store.name} ${entry}` : `the ${store.name} holds no ${variable} for ${kind} ${entry}`
}
