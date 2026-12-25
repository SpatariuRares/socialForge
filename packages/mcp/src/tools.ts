/**
 * The tools of the Social Forge server: one thin, typed door per command of
 * each package, so a client without a terminal (or a model that prefers a
 * schema) runs the same commands the skills name. A tool never does more than
 * its command: it runs it in the folder given, and answers its exit code and
 * output. The skills stay the guide; the tools are the hands.
 *
 * Live or costly actions (scheduling into the queue, approving, deploying a
 * Worker, downloading 5 GB of weights) take `confirm: true`, which the model
 * may set only after the author said yes to that exact action, and are marked
 * destructive so the client asks before each call.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { studioVoice } from './voice.ts'

/** What a command answered. */
export interface Ran {
  command: string
  exitCode: number
  stdout: string
  stderr: string
}

/** Runs `file` with `args` in `cwd`; never through a shell, never throws on a failing exit code. */
export type Runner = (file: string, args: string[], options: { cwd: string; timeoutMs: number; env?: Record<string, string> }) => Promise<Ran>

const LIMIT = 40_000
/** The end of a long output, where the answer and the error are. */
const tail = (text: string) => (text.length > LIMIT ? `[… ${text.length - LIMIT} characters cut]\n${text.slice(-LIMIT)}` : text)

export const runCommand: Runner = (file, args, { cwd, timeoutMs, env }) =>
  new Promise((resolve) => {
    execFile(file, args, { cwd, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof (error as { code?: unknown }).code === 'number' ? ((error as { code: number }).code) : 1
      const killed = error !== null && (error as { killed?: boolean }).killed ? `\n(stopped after ${timeoutMs / 1000} s)` : ''
      resolve({ command: [file, ...args].join(' '), exitCode: code, stdout: tail(String(stdout)), stderr: tail(String(stderr) + killed) })
    })
  })

/** What Studio answered. */
export interface Answered {
  status: number
  body: unknown
}

export type StudioFetch = (path: string, init?: { method?: string; body?: unknown }) => Promise<Answered>

export function studioFetch(base: string, fetch: typeof globalThis.fetch = globalThis.fetch): StudioFetch {
  return async (path, init = {}) => {
    let response: Response
    try {
      response = await fetch(new URL(path, base), {
        method: init.method ?? 'GET',
        ...(path.includes('/voice/') || path.includes('/voice?') ? { redirect: 'error' } : {}),
        ...(init.body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) }),
      })
    } catch (error) {
      throw new Error(`Studio does not answer at ${base} (${(error as Error).message}): start it with npm run studio`)
    }
    if (path.endsWith('/voice/speak') && response.ok && response.headers.get('content-type')?.split(';')[0] === 'audio/wav') {
      return { status: response.status, body: Buffer.from(await response.arrayBuffer()) }
    }
    const text = await response.text()
    let body: unknown = text
    try {
      body = JSON.parse(text)
    } catch {
      // Not JSON: the text as it came.
    }
    return { status: response.status, body }
  }
}

export interface ToolContext {
  root: string
  studioUrl: string
  run?: Runner
  studio?: StudioFetch
}

const MINUTE = 60_000
const project = z.string().describe('The page\'s project folder (the one with reelforge.toml, or a folder below it). Absolute path.')
const post = z.string().min(1).describe('The post id (its folder name)')
const confirm = z.literal(true).describe('Set only after the author said yes to this exact action in this conversation')
const profile = z.string().optional().describe('The Studio profile id (GET profiles); omit with a single profile')

type Result = { content: { type: 'text'; text: string }[]; structuredContent: Record<string, unknown>; isError?: boolean }

const ranResult = (ran: Ran): Result => ({
  content: [{ type: 'text', text: [`$ ${ran.command}`, `exit ${ran.exitCode}`, ran.stdout, ran.stderr].filter(Boolean).join('\n') }],
  structuredContent: { ...ran },
  ...(ran.exitCode !== 0 && { isError: true }),
})

const answeredResult = (answered: Answered): Result => ({
  content: [{ type: 'text', text: typeof answered.body === 'string' ? answered.body : JSON.stringify(answered.body, null, 2) }],
  structuredContent: { status: answered.status, body: answered.body },
  ...(answered.status >= 400 && { isError: true }),
})

const ranOutput = { command: z.string(), exitCode: z.number(), stdout: z.string(), stderr: z.string() }
const answeredOutput = { status: z.number(), body: z.unknown() }

const READ = { readOnlyHint: true, openWorldHint: false } as const
const LOCAL = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const
const LIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: true } as const

/** The tool names, by package, for the README and the tests. */
export const TOOLS = {
  forge: [
    'forge_info', 'forge_check', 'forge_fill', 'forge_render', 'forge_deliver', 'forge_sync', 'forge_three_check',
    'forge_montage_silences', 'forge_montage_assemble', 'forge_presenter_track', 'forge_variants_check', 'forge_variants_rank', 'forge_approve',
  ],
  analytics: ['analytics_report'],
  studio: [
    'studio_profiles', 'studio_calendar', 'studio_post_media', 'studio_analytics', 'studio_analytics_week', 'studio_schedule_slots', 'studio_schedule_check',
    'studio_schedule', 'studio_move', 'studio_unschedule',
  ],
  publisher: ['publisher_deploy_check', 'publisher_deploy'],
  prompter: ['prompter_check', 'prompter_align'],
  'voice-clone': ['voice_clone_setup', 'voice_clone_status', 'voice_clone_prepare', 'voice_clone_speak'],
} as const

/** A runner that answers, instead of running, when the script it would run is not there: a package not built or not installed. */
export function checkingScripts(run: Runner, exists: (path: string) => boolean = existsSync): Runner {
  return async (file, args, options) => {
    const script = args.find((arg) => /\.(c|m)?(j|t)s$/.test(arg))
    if (script !== undefined && !exists(script)) {
      return { command: [file, ...args].join(' '), exitCode: 127, stdout: '', stderr: `${script} is missing: install and build the packages (npm run setup in the root of Social Forge)` }
    }
    return run(file, args, options)
  }
}

export function registerTools(server: McpServer, context: ToolContext): void {
  const run = context.run ?? checkingScripts(runCommand)
  const studio = context.studio ?? studioFetch(context.studioUrl)
  const node = process.execPath
  const forge = (bin: string, args: string[], cwd: string, timeoutMs = 10 * MINUTE) =>
    run(node, [join(context.root, 'packages/forge/dist', bin), ...args], { cwd, timeoutMs })
  const reelforge = (args: string[], cwd: string, timeoutMs?: number) => forge('cli/bin.js', args, cwd, timeoutMs)
  const pkg = (name: string) => join(context.root, 'packages', name)
  const tsx = (name: string, args: string[], cwd: string, timeoutMs: number) =>
    run(node, ['--import', 'tsx', join(pkg(name), 'src/bin.ts'), ...args], { cwd, timeoutMs })
  const prefix = (id: string | undefined) => (id ? `/api/p/${encodeURIComponent(id)}` : '/api')

  const command = (
    name: string,
    description: string,
    input: z.ZodRawShape,
    annotations: Record<string, boolean>,
    handler: (args: any) => Promise<Ran>,
  ) =>
    server.registerTool(
      name,
      { description, inputSchema: z.object(input), outputSchema: z.object(ranOutput), annotations },
      async (args: any) => ranResult(await handler(args)),
    )
  const ask = (
    name: string,
    description: string,
    input: z.ZodRawShape,
    annotations: Record<string, boolean>,
    handler: (args: any) => Promise<Answered>,
  ) =>
    server.registerTool(
      name,
      { description, inputSchema: z.object(input), outputSchema: z.object(answeredOutput), annotations },
      async (args: any) => answeredResult(await handler(args)),
    )

  // forge: the engine's `reelforge`, from the page's project folder.
  command('forge_info', 'The resolved project: root, folders, states, page, post types, brand pack and knowledge files (`reelforge info --json`).', { project }, READ, ({ project }) => reelforge(['info', '--json'], project, MINUTE))
  command('forge_check', 'The rules of the page and the model on a post\'s copy.json and facts.json, its formats and assets, then the project checks (`reelforge check`). Run it after every edit of copy.json or facts.json.', { project, post }, READ, ({ project, post }) => reelforge(['check', post], project, 5 * MINUTE))
  command('forge_fill', 'The HyperFrames projects of a post in the renders folder, without rendering (`reelforge fill`).', { project, post }, LOCAL, ({ project, post }) => reelforge(['fill', post], project))
  command('forge_render', 'Fill, check and render a post, or one piece of it, into the renders folder (`reelforge render`). Can take minutes.', { project, post, piece: z.enum(['reel', 'carousel', 'image', 'caption']).optional().describe('Only this piece') }, LOCAL, ({ project, post, piece }) => reelforge(['render', post, ...(piece ? [piece] : [])], project, 30 * MINUTE))
  command('forge_deliver', 'The delivery folder of a post: renders again only what changed, checks the slides, writes slides, caption and preview (`reelforge deliver --json`).', { project, post, force: z.boolean().optional().describe('Render everything again') }, LOCAL, ({ project, post, force }) => reelforge(['deliver', post, ...(force ? ['--force'] : []), '--json'], project, 30 * MINUTE))
  command('forge_sync', 'Preview each model\'s example in the configured formats (`reelforge sync`).', { project }, LOCAL, ({ project }) => reelforge(['sync'], project, 30 * MINUTE))
  command('forge_three_check', 'Check the Three.js models of the brand pack (`reelforge three check`).', { project }, READ, ({ project }) => reelforge(['three', 'check'], project, 5 * MINUTE))
  command('forge_montage_silences', 'The speech ranges of each clip of a montage\'s footage folder, raw material for cuts.json; writes nothing (`reelforge montage silences --json`).', { project, post }, READ, ({ project, post }) => reelforge(['montage', 'silences', post, '--json'], project, 10 * MINUTE))
  command('forge_montage_assemble', 'Cut the footage of a montage from cuts.json into footage.mp4 and the cleaned voice.wav (`reelforge montage assemble`).', { project, post }, LOCAL, ({ project, post }) => reelforge(['montage', 'assemble', post], project, 30 * MINUTE))
  command('forge_presenter_track', 'Analyse voice.wav into the presenter\'s lip sync and poses, after the final audio (`reelforge presenter-track`).', { project, post }, LOCAL, ({ project, post }) => reelforge(['presenter-track', post], project, 10 * MINUTE))
  command('forge_variants_check', 'The reader test of a post\'s variants: what is still to be read and the prompt files for the blind readers (`reelforge variants check --json`).', { project, post }, READ, ({ project, post }) => reelforge(['variants', 'check', post, '--json'], project, 5 * MINUTE))
  command('forge_variants_rank', 'The finalists of the reader test, above the threshold of every profile (`reelforge variants rank --json`).', { project, post }, READ, ({ project, post }) => reelforge(['variants', 'rank', post, '--json'], project, 5 * MINUTE))
  command('forge_approve', 'Move a post from the drafts to the approved, with a commit (`reelforge approve`). Approval is the author\'s decision.', { project, post, confirm }, { ...LIVE, openWorldHint: false }, ({ project, post }) => reelforge(['approve', post], project, 5 * MINUTE))

  // analytics: the report over the posts' insights.json.
  command('analytics_report', 'The numbers of the published posts beside their creative choices, from their insights.json (`forge-analytics report --json`).', {
    content: z.string().describe('The page\'s content folder. Absolute path.'),
    checkpoint: z.number().int().positive().optional().describe('Only this reading day (2, 7, 28)'),
    renders: z.string().optional().describe('The renders folder, for the creative choices of handoff.json'),
  }, READ, ({ content, checkpoint, renders }) =>
    run(node, [join(context.root, 'packages/analytics/dist/bin.js'), 'report', ...(checkpoint ? [String(checkpoint)] : []), '--json', `--content=${content}`, ...(renders ? [`--renders=${renders}`] : [])], { cwd: context.root, timeoutMs: 2 * MINUTE }))

  // studio: its HTTP API, at the URL Studio answers on.
  ask('studio_profiles', 'The profiles Studio serves, with their ids.', {}, READ, () => studio('/api/profiles'))
  ask('studio_calendar', 'The editorial calendar of a profile: posts with state, date, offers and problems, signals, candidates. Loading it also fills insights.json and the collector\'s follow list (additive).', { profile }, { ...LOCAL, idempotentHint: true }, ({ profile }) => studio(`${prefix(profile)}/calendar`))
  ask('studio_post_media', 'A post\'s slides, reel or image and its caption as the preview shows them (off-plan posts from Instagram).', {
    profile, cf: z.array(z.string()).min(1).describe('The post folders: `cf`, then those of `alsoIn`'), format: z.enum(['carousel', 'reel', 'image']),
  }, READ, ({ profile, cf, format }) => studio(`${prefix(profile)}/post-media?${new URLSearchParams([...cf.map((folder: string) => ['cf', folder]), ['format', format]])}`))
  ask('studio_analytics', 'The latest Instagram reading of each post of a profile, off-plan posts included.', { profile }, READ, ({ profile }) => studio(`${prefix(profile)}/analytics`))
  ask(
    'studio_analytics_week',
    'The weekly report of a profile: each post of one week (Monday to Sunday, in the profile time zone) beside the median of its earlier posts of the same format read on the same day, and `brief`, the same week written for an AI model to analyse. Without week, the last full week.',
    { profile, week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Any day of the week, YYYY-MM-DD') },
    READ,
    ({ profile, week }) => studio(`${prefix(profile)}/analytics/week${week ? `?${new URLSearchParams({ week })}` : ''}`),
  )
  ask('studio_schedule_slots', 'Free publishing slots for a post from a day on.', { profile, post: z.string().describe('The post id as the calendar names it'), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD') }, READ, ({ profile, post, from }) => studio(`${prefix(profile)}/schedule/slots?${new URLSearchParams({ post, from })}`))
  const slot = { at: z.string().optional().describe('The moment, ISO 8601 with offset'), day: z.string().optional().describe('YYYY-MM-DD, with time'), time: z.string().optional().describe('HH:MM, with day') }
  ask('studio_schedule_check', 'Whether a post can go in the queue at a slot, and why not; changes nothing.', { profile, post: z.string(), ...slot }, READ, ({ profile, post, at, day, time }) => studio(`${prefix(profile)}/schedule/check`, { method: 'POST', body: { post, at, day, time } }))
  ask('studio_schedule', 'Put an approved post in the publishing queue at a slot: it will be published at that time. Live.', { profile, post: z.string(), ...slot, confirm }, LIVE, ({ profile, post, at, day, time }) => studio(`${prefix(profile)}/schedule`, { method: 'POST', body: { post, at, day, time } }))
  ask('studio_move', 'Move a queued item to another slot or day. Live.', { profile, item: z.string().describe('The queue item id'), ...slot, confirm }, LIVE, ({ profile, item, at, day, time }) => studio(`${prefix(profile)}/schedule/move`, { method: 'POST', body: { item, at, day, time } }))
  ask('studio_unschedule', 'Take a queued item out of the queue. Live.', { profile, item: z.string().describe('The queue item id'), confirm }, LIVE, ({ profile, item }) => studio(`${prefix(profile)}/unschedule`, { method: 'POST', body: { item } }))

  // publisher: the Worker's own scripts.
  // The package's own wrangler, run by node: no npm and no shell, the same on every system.
  const wrangler = (args: string[], timeoutMs: number) =>
    run(node, [join(pkg('publisher'), 'node_modules/wrangler/bin/wrangler.js'), ...args], { cwd: pkg('publisher'), timeoutMs, env: { WRANGLER_SEND_METRICS: 'false' } })
  command('publisher_deploy_check', 'A dry run of the publisher Worker\'s deploy (`npm run deploy:check`: wrangler deploy --dry-run); deploys nothing.', {}, READ, () => wrangler(['deploy', '--dry-run', '--outdir', 'dist'], 5 * MINUTE))
  command('publisher_deploy', 'Deploy the publisher Worker to Cloudflare (`npm run deploy`). Live: it publishes the queue from then on.', { confirm }, LIVE, () => wrangler(['deploy'], 10 * MINUTE))

  // prompter: the commands besides the listening screen, which is interactive.
  command('prompter_check', 'Listen to a recording and print its moments (pauses, pace, stumbles); writes nothing.', { recording: z.string().describe('The recording file. Absolute path.') }, READ, ({ recording }) => tsx('prompter', ['check', recording, '--json'], pkg('prompter'), 10 * MINUTE))
  command('prompter_align', 'Write the times of one of the phone\'s clips in the post\'s bloopers.json.', { folder: z.string().describe('The post folder. Absolute path.'), clip: z.string().describe('The clip file'), session: z.string().optional() }, LOCAL, ({ folder, clip, session }) => tsx('prompter', ['align', folder, clip, ...(session ? [`--session=${session}`] : [])], pkg('prompter'), 10 * MINUTE))

  // Studio profiles and standalone CLI profiles live in distinct stores.
  const voice = studioVoice(context.studioUrl, studio)
  const studioProfile = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/).describe('Channel ID from studio_profiles')
  const target = {
    studioProfile: studioProfile.optional(),
    profile: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/).optional().describe('Standalone CLI profile only. Omit for Studio.'),
  }
  const invalidTarget = (): Promise<Ran> => Promise.resolve({
    command: 'Voice Clone', exitCode: 1, stdout: '',
    stderr: 'Specify studioProfile for a channel or profile for a standalone CLI voice. A revision only applies to Studio.',
  })
  command('voice_clone_setup', 'Install the Python environment and download about 5 GB of VoxCPM2 weights.', { confirm }, { ...LIVE, destructiveHint: false }, () => tsx('voice-clone', ['setup'], pkg('voice-clone'), 60 * MINUTE))
  ask('voice_clone_status', 'Check the voice saved in Studio for this channel. Returns metadata only. A null voice means none is saved.', { studioProfile }, READ, ({ studioProfile }) => voice.status(studioProfile))
  command('voice_clone_prepare', 'Create a voice from authorized recordings and exact transcripts. Specify studioProfile for a Studio channel or profile for a standalone CLI voice. Never replaces an existing voice.', {
    ...target, clean: z.boolean().optional(),
    clips: z.array(z.object({ file: z.string().min(1).describe('Absolute local recording path'), start: z.number().nonnegative(), end: z.number().positive(), transcript: z.string().min(1) })).min(1),
  }, LOCAL, ({ clips, studioProfile, profile, clean }) => {
    if (Boolean(studioProfile) === Boolean(profile)) return invalidTarget()
    if (studioProfile) return voice.run(studioProfile, { clips, clean })
    const files = clips.flatMap((clip: { file: string; start: number; end: number; transcript: string }) => [clip.file, String(clip.start), String(clip.end), clip.transcript])
    return tsx('voice-clone', ['prepare', '--profile', profile, ...(clean ? ['--clean'] : []), '--', ...files], pkg('voice-clone'), 30 * MINUTE)
  })
  command('voice_clone_speak', 'Generate a local WAV. Use studioProfile for the voice saved in a Studio channel, or profile for a standalone CLI voice. Choose exactly one.', {
    ...target, text: z.string().min(1).max(300), out: z.string().optional().describe('Absolute path to a new WAV file.'),
    seed: z.number().int().min(0).max(0xffffffff).optional(),
    revision: z.string().min(1).optional().describe('Optional Studio revision from voice_clone_status to require this exact voice.'),
  }, LOCAL, ({ text, out, studioProfile, profile, seed, revision }) => {
    if (Boolean(studioProfile) === Boolean(profile) || (revision && !studioProfile)) return invalidTarget()
    if (studioProfile) return voice.run(studioProfile, { text, out, seed, revision })
    return tsx('voice-clone', ['speak', '--profile', profile, ...(out ? ['--out', out] : []), ...(seed !== undefined ? ['--seed', String(seed)] : []), '--', text], pkg('voice-clone'), 30 * MINUTE)
  })
}
