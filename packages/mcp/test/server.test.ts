// The server's catalog: every skill loads under the strict rules of SEP-2640, every placeholder
// it writes is one the server fills, and a client on stdio sees the skills with the commands of
// this checkout. No network: the server is spawned from source with tsx-free type stripping.
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { commands, fill, ROOT, SKILLS_DIR, skillCatalog } from '../src/server.ts'

function markdown(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? markdown(path) : name.endsWith('.md') ? [path] : []
  })
}

describe('the skills catalog', () => {
  it('loads every skill folder, each named after its folder', async () => {
    const catalog = await skillCatalog()
    const folders = readdirSync(SKILLS_DIR).filter((name) => statSync(join(SKILLS_DIR, name)).isDirectory()).sort()
    expect(catalog.entries.map((entry) => entry.frontmatter.name).sort()).toEqual(folders)
    expect(folders).toContain('social-forge')
  })

  it('writes only placeholders the server fills', () => {
    const known = new Set(Object.keys(commands()))
    const unknown = markdown(SKILLS_DIR).flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(/\{\{([^}]+)\}\}/g)].map((match) => `${path}: {{${match[1]}}}`).filter((line) => !known.has(line.split('{{')[1]!.slice(0, -2))),
    )
    expect(unknown).toEqual([])
  })

  it('ends every skill with the date and the model it was reviewed with', () => {
    const missing = readdirSync(SKILLS_DIR)
      .filter((name) => statSync(join(SKILLS_DIR, name)).isDirectory())
      .filter((name) => !/Reviewed: \d{4}-\d{2}-\d{2}, [a-z0-9-]+\.?\s*$/.test(readFileSync(join(SKILLS_DIR, name, 'SKILL.md'), 'utf8')))
    expect(missing).toEqual([])
  })

  it('has an eval file for every skill', () => {
    const evals = join(SKILLS_DIR, '..', 'evals')
    const missing = readdirSync(SKILLS_DIR)
      .filter((name) => statSync(join(SKILLS_DIR, name)).isDirectory() && name !== 'social-forge')
      .filter((name) => !readdirSync(evals).includes(`${name}.md`))
    expect(missing).toEqual([])
  })

  it('points the commands at this checkout, never at a reelforge on the PATH', () => {
    expect(fill('run {{reelforge}} check x', commands('/tmp/sf'))).toBe(`run node ${JSON.stringify(join('/tmp/sf', 'packages/forge/dist/cli/bin.js'))} check x`)
    expect(fill('{{nope}}', commands())).toBe('{{nope}}')
    expect(ROOT).toBe(join(SKILLS_DIR, '..', '..', '..'))
  })
})

describe('the server on stdio', () => {
  it('declares the skills extension and serves the skills with the commands filled', async () => {
    const child = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', join(SKILLS_DIR, '..', 'src', 'main.ts')], { stdio: ['pipe', 'pipe', 'pipe'] })
    const answers = new Map<number, (message: Record<string, unknown>) => void>()
    let buffer = ''
    child.stdout.on('data', (data: Buffer) => {
      buffer += data
      for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        if (line.trim()) {
          const message = JSON.parse(line) as { id: number }
          answers.get(message.id)?.(message)
        }
      }
    })
    let id = 0
    const meta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
      'io.modelcontextprotocol/clientCapabilities': { extensions: { 'io.modelcontextprotocol/skills': {} } },
    }
    const call = (method: string, params: Record<string, unknown> = {}) =>
      new Promise<Record<string, any>>((resolve) => {
        const n = ++id
        answers.set(n, resolve)
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params: { ...params, _meta: meta } })}\n`)
      })
    try {
      const discover = await call('server/discover')
      expect(discover.result.supportedVersions).toContain('2026-07-28')
      expect(discover.result.capabilities.extensions['io.modelcontextprotocol/skills']).toBeDefined()
      expect(discover.result.instructions).toContain('social-forge')

      const list = await call('skills/list')
      expect(list.result.skills.map((skill: { uri: string }) => skill.uri)).toContain('skill://social-forge/SKILL.md')

      const read = await call('resources/read', { uri: 'skill://social-forge/SKILL.md' })
      const text = read.result.contents[0].text as string
      expect(text).toContain(`node ${JSON.stringify(join(ROOT, 'packages/forge/dist/cli/bin.js'))}`)
      expect(text).not.toContain('{{')
    } finally {
      child.kill()
    }
  }, 20_000)
})
