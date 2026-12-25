// The tools: each runs its package's command in the folder it is given, with the arguments the
// command line takes, and answers its exit code and output; a live tool refuses without confirm.
// A fake runner and a fake Studio: nothing runs, nothing is sent.
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/server'
import { registerTools, TOOLS, type Ran } from '../src/tools.ts'

type Handler = (args: Record<string, unknown>) => Promise<{ structuredContent: Record<string, unknown>; isError?: boolean }>
interface Registered {
  config: { inputSchema: { safeParse(value: unknown): { success: boolean } }; annotations: Record<string, boolean> }
  handler: Handler
}

function setup() {
  const tools = new Map<string, Registered>()
  const server = { registerTool: (name: string, config: Registered['config'], handler: Handler) => void tools.set(name, { config, handler }) }
  const runs: { file: string; args: string[]; cwd: string }[] = []
  const requests: { path: string; method?: string; body?: unknown }[] = []
  registerTools(server as unknown as McpServer, {
    root: '/sf',
    studioUrl: 'http://127.0.0.1:4321',
    run: async (file, args, { cwd }) => {
      runs.push({ file, args, cwd })
      return { command: [file, ...args].join(' '), exitCode: 0, stdout: 'ok', stderr: '' } satisfies Ran
    },
    studio: async (path, init) => {
      requests.push({ path, ...init })
      return { status: 200, body: { ok: true } }
    },
  })
  const call = async (name: string, args: Record<string, unknown>) => {
    const tool = tools.get(name)!
    if (!tool.config.inputSchema.safeParse(args).success) return 'refused by its schema'
    return tool.handler(args)
  }
  return { tools, runs, requests, call }
}

describe('the tools of every package', () => {
  it('registers every tool the README lists, each with its annotations', () => {
    const { tools } = setup()
    expect([...tools.keys()].sort()).toEqual(Object.values(TOOLS).flat().sort())
    for (const [name, tool] of tools) expect(tool.config.annotations, name).toBeDefined()
  })

  it('runs the engine\'s reelforge of this checkout in the project folder', async () => {
    const { runs, call } = setup()
    await call('forge_check', { project: '/page', post: 'moss' })
    await call('forge_render', { project: '/page', post: 'moss', piece: 'carousel' })
    expect(runs).toEqual([
      { file: process.execPath, args: [join('/sf', 'packages/forge/dist', 'cli/bin.js'), 'check', 'moss'], cwd: '/page' },
      { file: process.execPath, args: [join('/sf', 'packages/forge/dist', 'cli/bin.js'), 'render', 'moss', 'carousel'], cwd: '/page' },
    ])
  })

  it('answers a failing command as an error with its output', async () => {
    const { tools } = setup()
    const failing = new Map<string, Registered>()
    registerTools({ registerTool: (name: string, config: Registered['config'], handler: Handler) => void failing.set(name, { config, handler }) } as unknown as McpServer, {
      root: '/sf', studioUrl: 'http://x', run: async () => ({ command: 'c', exitCode: 1, stdout: '', stderr: 'slide 3 needs logos/alter.png' }),
    })
    const result = await failing.get('forge_check')!.handler({ project: '/page', post: 'moss' })
    expect(result.isError).toBe(true)
    expect(result.structuredContent.stderr).toContain('alter.png')
    expect(tools.size).toBe(failing.size)
  })

  it('refuses a live tool without confirm, and marks it destructive', async () => {
    const { tools, runs, requests, call } = setup()
    for (const name of ['forge_approve', 'studio_schedule', 'studio_move', 'studio_unschedule', 'publisher_deploy', 'voice_clone_setup']) {
      expect(tools.get(name)!.config.annotations.readOnlyHint, name).toBe(false)
    }
    expect(await call('studio_schedule', { post: 'moss', day: '2026-12-30', time: '12:30' })).toBe('refused by its schema')
    expect(await call('publisher_deploy', {})).toBe('refused by its schema')
    expect(await call('forge_approve', { project: '/page', post: 'moss', confirm: false })).toBe('refused by its schema')
    expect(runs).toEqual([])
    expect(requests).toEqual([])
  })

  it('sends Studio the request its routes read, under the profile', async () => {
    const { requests, call } = setup()
    await call('studio_schedule', { profile: 'spat-i00', post: 'moss', day: '2026-12-30', time: '12:30', confirm: true })
    await call('studio_post_media', { cf: ['instagram/180', 'published/moss'], format: 'carousel' })
    expect(requests).toEqual([
      { path: '/api/p/spat-i00/schedule', method: 'POST', body: { post: 'moss', day: '2026-12-30', time: '12:30' } },
      { path: '/api/post-media?cf=instagram%2F180&cf=published%2Fmoss&format=carousel' },
    ])
  })

  it('reads the weekly report of a week, or of the last full week, and never changes anything', async () => {
    const { tools, requests, call } = setup()
    expect(tools.get('studio_analytics_week')!.config.annotations.readOnlyHint).toBe(true)
    await call('studio_analytics_week', { profile: 'spat-i00', week: '2026-12-14' })
    await call('studio_analytics_week', {})
    expect(await call('studio_analytics_week', { week: '14 Dec' })).toBe('refused by its schema')
    expect(requests).toEqual([{ path: '/api/p/spat-i00/analytics/week?week=2026-12-14' }, { path: '/api/analytics/week' }])
  })

  it('runs the analytics report, the publisher\'s wrangler and the packages\' own bins', async () => {
    const { runs, call } = setup()
    await call('analytics_report', { content: '/page/content', checkpoint: 7 })
    await call('publisher_deploy_check', {})
    await call('voice_clone_speak', { profile: 'demo', text: 'Ciao.', out: '/tmp/a.wav' })
    expect(runs.map((run) => run.args)).toEqual([
      [join('/sf', 'packages/analytics/dist/bin.js'), 'report', '7', '--json', '--content=/page/content'],
      [join('/sf', 'packages/publisher', 'node_modules/wrangler/bin/wrangler.js'), 'deploy', '--dry-run', '--outdir', 'dist'],
      ['--import', 'tsx', join('/sf', 'packages/voice-clone', 'src/bin.ts'), 'speak', '--profile', 'demo', '--out', '/tmp/a.wav', '--', 'Ciao.'],
    ])
  })

  it('requires an unambiguous voice target and never falls back from Studio to the CLI', async () => {
    const { runs, requests, call } = setup()
    for (const target of [{}, { profile: 'one', studioProfile: 'two' }, { profile: 'default', revision: 'r' }]) {
      expect(await call('voice_clone_speak', { ...target, text: 'Ciao' })).toMatchObject({ isError: true })
    }
    expect(await call('voice_clone_status', { studioProfile: '..' })).toBe('refused by its schema')
    expect(requests).toEqual([])
    expect(await call('voice_clone_speak', { studioProfile: 'second', text: 'Ciao' })).toMatchObject({ isError: true })
    expect(requests).toEqual([{ path: '/api/p/second/voice?view=status' }])
    expect(runs).toEqual([])
  })
})

describe('a package that is not built', () => {
  it('answers what to do instead of a bare failure', async () => {
    const { checkingScripts } = await import('../src/tools.ts')
    const run = checkingScripts(async () => { throw new Error('must not run') }, () => false)
    const ran = await run(process.execPath, ['/sf/packages/forge/dist/cli/bin.js', 'info'], { cwd: '/page', timeoutMs: 1000 })
    expect(ran.exitCode).toBe(127)
    expect(ran.stderr).toContain('npm run setup')
  })
})
