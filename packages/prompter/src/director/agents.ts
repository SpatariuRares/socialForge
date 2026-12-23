/** The agents the director can be. Each one only reads a text and answers: it runs without tools,
 * or without permission for any, and never with a flag that skips the permissions. */

import { basename, extname } from 'node:path'

export type AgentName = 'claude' | 'codex' | 'agy'

export interface Agent {
  /** What `bloopers.json` calls it. */
  id: string
  /** What the page and the terminal call it. */
  title: string
  program: string
  args: string[]
  /** What the author does to log in. */
  login: string
  /** A command that ends with 0 only when the agent is logged in. */
  loginCheck?: string[]
  /** Keys that would be billed for each request, in place of the account the agent is logged in to. */
  keys: string[]
  /** Its standard error while it waits for a login that nobody can give. */
  waitsForLogin?: RegExp
  /** The request as its standard input wants it, when it is not the plain text. */
  input?: (request: string) => string
}

const CODEX_CONFIG = [
  'web_search="disabled"',
  'features.shell_tool=false',
  'features.view_image=false',
  'features.apps=false',
  'features.multi_agent=false',
  'features.hooks=false',
  'features.remote_plugin=false',
]

/** Agy has no option that takes the tools away; a deny rule wins in every mode. */
const AGY_SETTINGS = {
  permissions: {
    allow: [],
    ask: [],
    deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'],
  },
}

export const AGENTS: Record<AgentName, Agent> = {
  claude: {
    id: 'claude',
    title: 'Claude Code',
    program: 'claude',
    args: [
      '--print',
      ...['--output-format', 'json'],
      ...['--tools', ''],
      '--strict-mcp-config',
      '--safe-mode',
      '--restricted',
      ...['--permission-mode', 'dontAsk'],
      '--no-session-persistence',
    ],
    login: 'apri claude e scrivi /login',
    keys: ['ANTHROPIC_API_KEY'],
  },
  codex: {
    id: 'codex',
    title: 'Codex',
    program: 'codex',
    args: [
      'exec',
      '--skip-git-repo-check',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      ...['--sandbox', 'read-only'],
      ...['--color', 'never'],
      ...CODEX_CONFIG.flatMap((setting) => ['-c', setting]),
      '-',
    ],
    login: 'lancia codex login',
    loginCheck: ['login', 'status'],
    keys: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
  },
  agy: {
    id: 'agy',
    title: 'Agy',
    program: 'agy',
    // On the standard input, because an argument has a limit of length and any user can read it.
    args: [
      ...['--input-format', 'stream-json'],
      ...['--output-format', 'stream-json'],
      '--sandbox',
      ...['--settings', JSON.stringify(AGY_SETTINGS)],
    ],
    login: 'apri agy ed entra con il tuo account Google',
    keys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    waitsForLogin: /authentication required/i,
    input: (request) => JSON.stringify({ event: 'user', message: { content: request } }) + '\n',
  },
}

/** Another command: it reads the request on its standard input and prints the answer. */
export function customAgent([program, ...args]: [string, ...string[]]): Agent {
  const id = basename(program, extname(program))
  return { id, title: id, program, args, login: 'accedi dal terminale', keys: [] }
}
