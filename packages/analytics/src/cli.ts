import { report, ReportError, SCHEMA_VERSION, tsv } from './report.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

export const USAGE = `Usage: forge-analytics report [checkpoint] [--json] --content=<folder> [--renders=<folder>] [--states=<drafts,approved,published>]`

const DEFAULT_STATES = ['drafts', 'approved', 'published']

/** Runs the command line with `argv` (without node and the script) and returns its exit code. */
export function main(argv: string[], io: Io): number {
  const [command, ...rest] = argv
  if (command === '--help' || command === '-h') {
    io.stdout(USAGE + '\n')
    return 0
  }
  if (command !== 'report') return usage(io)

  let json = false
  let content: string | undefined
  let renders: string | undefined
  let states = DEFAULT_STATES
  const positional: string[] = []
  for (const arg of rest) {
    if (arg === '--json') json = true
    else if (arg.startsWith('--content=')) content = arg.slice('--content='.length)
    else if (arg.startsWith('--renders=')) renders = arg.slice('--renders='.length)
    else if (arg.startsWith('--states=')) states = arg.slice('--states='.length).split(',').map((s) => s.trim()).filter(Boolean)
    else if (arg.startsWith('-') && !/^-\d/.test(arg)) return usage(io)
    else positional.push(arg)
  }
  if (positional.length > 1) return usage(io)
  if (!content) {
    io.stderr('report: pass the content folder with --content=<folder>\n')
    return 2
  }

  try {
    const found = report({ content, renders, states, checkpoint: positional[0], warn: (line) => io.stderr(line + '\n') })
    io.stdout(json ? JSON.stringify({ schema_version: SCHEMA_VERSION, checkpoint: found.checkpoint, rows: found.rows }, null, 2) + '\n' : tsv(found.rows) + '\n')
    return 0
  } catch (error) {
    if (error instanceof ReportError) {
      io.stderr(error.message + '\n')
      return 1
    }
    throw error
  }
}

function usage(io: Io): number {
  io.stderr(USAGE + '\n')
  return 2
}


