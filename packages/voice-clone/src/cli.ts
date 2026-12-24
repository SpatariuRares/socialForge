import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { prepare, type Clip } from './profile.ts'
import type { Engine } from './engine.ts'

const help = `npm run voice-clone -- setup
npm run voice-clone -- prepare [--profile NAME] [--clean] FILE START END "TRANSCRIPT" [...]
npm run voice-clone -- speak [--profile NAME] [--out FILE.wav] [--seed N] [--reference-only] "TEXT"

Repeat groups of four arguments to combine clips. Times are in seconds.
The default profile is "default". Existing profiles and recordings are never replaced.`

interface Context {
  cwd: string
  home: string
  engine: Engine
}

export function run(argv: string[], { cwd, home, engine }: Context): string {
  const [command, ...args] = argv
  if (!command || command === '--help' || command === '-h') return help
  if (command === 'setup' && !args.length) {
    engine({ command })
    return 'VoxCPM2 is ready.'
  }
  if (command !== 'prepare' && command !== 'speak') throw new Error(help)

  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      profile: { type: 'string', default: 'default' },
      clean: { type: 'boolean' },
      out: { type: 'string' },
      seed: { type: 'string' },
      'reference-only': { type: 'boolean' },
    },
  })
  const name = values.profile
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name)) throw new Error('Invalid profile name')
  const directory = resolve(cwd, home, 'profiles', name)
  if (command === 'prepare') {
    if (values.out !== undefined || values.seed !== undefined || values['reference-only']) throw new Error(help)
    if (!positionals.length || positionals.length % 4) throw new Error(help)
    const clips: Clip[] = []
    for (let i = 0; i < positionals.length; i += 4) {
      const [file, start, end, transcript] = positionals.slice(i, i + 4)
      if (!file || !start?.trim() || !end?.trim() || !transcript) throw new Error(help)
      clips.push({ file: resolve(cwd, file), start: Number(start), end: Number(end), transcript })
    }
    if (existsSync(directory)) throw new Error('Profile already exists. Choose another --profile name.')
    prepare(directory, clips, !!values.clean)
    return directory
  }

  if (values.clean) throw new Error(help)
  const text = positionals.join(' ').trim()
  if (!text || text.length > 300) throw new Error('Provide 1 to 300 characters of text per take')
  const reference = join(directory, 'reference.wav')
  if (!existsSync(reference)) throw new Error('Missing profile. Run prepare first.')
  const prompt = values['reference-only'] ? undefined : readFileSync(join(directory, 'transcript.txt'), 'utf8').trim()
  if (prompt === '') throw new Error('Empty transcript. Try --reference-only.')
  const seed = Number(values.seed ?? 42)
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || values.seed?.trim() === '') {
    throw new Error('Expected an unsigned 32-bit seed')
  }
  const output = values.out === undefined
    ? resolve(cwd, home, 'takes', name + '-' + Date.now() + '.wav')
    : resolve(cwd, values.out)
  if (extname(output).toLowerCase() !== '.wav') throw new Error('Output must end in .wav')
  if (existsSync(output)) throw new Error('Output already exists. Choose a new filename.')
  mkdirSync(dirname(output), { recursive: true, mode: 0o700 })
  engine({ command, text, reference, prompt, output, seed })
  return output
}
