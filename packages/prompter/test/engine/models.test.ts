import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { ensureModels, MODEL_FILES, modelsFolder, type ModelFiles } from '../../src/engine/models.ts'

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'prompter-models-'))
})
afterEach(() => rm(folder, { recursive: true, force: true }))

/** Every file of the store with its own small text, so that nothing depends on the real sizes. */
const contents = Object.fromEntries(Object.keys(MODEL_FILES).map((name) => [name, `the ${name} model`])) as Record<keyof ModelFiles, string>
const files = Object.fromEntries(
  Object.entries(contents).map(([name, text]) => [
    name,
    { path: `${name}.bin`, url: `https://models.test/${name}`, size: text.length, sha256: createHash('sha256').update(text).digest('hex') },
  ]),
) as unknown as ModelFiles

/** A server that honours Range, as Hugging Face does; `answer` replaces the reply to a request. */
function server(answer: (url: string, range: string | null) => Response | undefined = () => undefined) {
  const asked: string[] = []
  const get = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const range = new Headers(init?.headers).get('range')
    asked.push(range ? `${url} ${range}` : url)
    const text = contents[url.split('/').at(-1) as keyof ModelFiles]
    return answer(url, range) ?? (range ? new Response(text.slice(Number(/\d+/.exec(range)![0])), { status: 206 }) : new Response(text))
  }
  return { asked, fetch: get as typeof fetch }
}

const allBut = async (missing: keyof ModelFiles) => {
  for (const [name, text] of Object.entries(contents)) if (name !== missing) await writeFile(join(folder, `${name}.bin`), text)
}

test('downloads every file, says how far it is and leaves nothing half done', async () => {
  const seen: [string, number, number][] = []
  const total = Object.values(contents).join('').length
  const paths = await ensureModels(join(folder, 'new'), (...progress) => seen.push(progress), { files, fetch: server().fetch })
  for (const [name, text] of Object.entries(contents)) expect(await readFile(paths[name as keyof ModelFiles], 'utf8')).toBe(text)
  expect((await readdir(join(folder, 'new'))).filter((name) => name.endsWith('.part'))).toEqual([])
  expect(seen.at(-1)).toEqual([expect.any(String), total, total])
})

test('what is already there is not asked again', async () => {
  await allBut('vad')
  const { asked, fetch } = server()
  await ensureModels(folder, () => {}, { files, fetch })
  await ensureModels(folder, () => {}, { files, fetch })
  expect(asked).toEqual(['https://models.test/vad'])
})

test('an interrupted download goes on from where it stopped', async () => {
  await allBut('vad')
  await writeFile(join(folder, 'vad.bin.part'), 'the va')
  const { asked, fetch } = server()
  const { vad } = await ensureModels(folder, () => {}, { files, fetch })
  expect(asked).toEqual(['https://models.test/vad bytes=6-'])
  expect(await readFile(vad, 'utf8')).toBe('the vad model')
})

test('a server that ignores the range sends the whole file, and the file is right', async () => {
  await allBut('vad')
  await writeFile(join(folder, 'vad.bin.part'), 'the va')
  const { fetch } = server(() => new Response(contents.vad))
  const { vad } = await ensureModels(folder, () => {}, { files, fetch })
  expect(await readFile(vad, 'utf8')).toBe('the vad model')
})

test('a corrupt download starts again from nothing', async () => {
  await allBut('vad')
  await writeFile(join(folder, 'vad.bin.part'), 'XXX')
  const { asked, fetch } = server()
  const { vad } = await ensureModels(folder, () => {}, { files, fetch })
  expect(asked).toEqual(['https://models.test/vad bytes=3-', 'https://models.test/vad'])
  expect(await readFile(vad, 'utf8')).toBe('the vad model')
})

test('a file of the wrong size is replaced', async () => {
  await allBut('vad')
  await writeFile(join(folder, 'vad.bin'), 'half')
  const { vad } = await ensureModels(folder, () => {}, { files, fetch: server().fetch })
  expect(await readFile(vad, 'utf8')).toBe('the vad model')
})

test('a file that arrives corrupt twice is an error, not a loop', async () => {
  await allBut('vad')
  const { asked, fetch } = server(() => new Response('another model'))
  await expect(ensureModels(folder, () => {}, { files, fetch })).rejects.toThrow(/vad\.bin.*checksum/)
  expect(asked).toHaveLength(2)
})

test.each([
  [429, 'Too many downloads for now: models.test asks to wait. Try again later.'],
  [503, 'Cannot download vad.bin: models.test answered 503.'],
])('the answer %i is one clear line', async (status, message) => {
  await allBut('vad')
  const { fetch } = server(() => new Response('<html>', { status }))
  await expect(ensureModels(folder, () => {}, { files, fetch })).rejects.toMatchObject({ message, italian: expect.stringContaining('più tardi') })
})

test('a broken connection says so and keeps what arrived', async () => {
  await allBut('vad')
  const broken = () => {
    let sent = false
    return new Response(
      new ReadableStream({
        pull(controller) {
          if (sent) return controller.error(new Error('socket hang up'))
          sent = true
          controller.enqueue(new TextEncoder().encode('the '))
        },
      }),
    )
  }
  await expect(ensureModels(folder, () => {}, { files, fetch: server(broken).fetch })).rejects.toThrow(
    'The download of vad.bin stopped (socket hang up). Start again to go on from there.',
  )
  expect(await readFile(join(folder, 'vad.bin.part'), 'utf8')).toBe('the ')
})

test.each([
  ['darwin', {}, '/home/me/Library/Caches/social-forge/prompter'],
  ['linux', {}, '/home/me/.cache/social-forge/prompter'],
  ['linux', { XDG_CACHE_HOME: '/cache' }, '/cache/social-forge/prompter'],
  ['win32', { LOCALAPPDATA: '/local' }, '/local/social-forge/prompter'],
  ['darwin', { PROMPTER_MODELS: '/models' }, '/models'],
] as const)('on %s with %o the models are in %s', (platform, env, expected) => {
  expect(normalize(modelsFolder(env, platform, '/home/me'))).toBe(normalize(expected))
})
