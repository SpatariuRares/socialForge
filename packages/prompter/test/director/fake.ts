/** Small fake agents, written in Node into a temporary folder, and an invented take for them. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { onTestFinished } from 'vitest'
import type { FinishedTake } from '../../src/director/director.ts'
import type { Heard } from '../../src/types.ts'

export function folder(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'prompter-test-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  return root
}

/** What a fake agent was given. */
export interface Call {
  args: string[]
  cwd: string
  cwdFiles: string[]
  env: Record<string, string>
  request: string
}

export interface Fake {
  /** The command of a custom agent. */
  command: string[]
  /** A folder to put on the PATH: it holds the fake under the name of a known agent. */
  bin: string
  root: string
  calls(): Call[]
}

/** An agent that notes down its call, then runs `body` (`request` and `args` are in scope). */
export function fake(body: string, name = 'agent'): Fake {
  const root = folder()
  const script = `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
const request = args[0] === 'login' ? '' : fs.readFileSync(0, 'utf8')
fs.appendFileSync(${JSON.stringify(join(root, 'calls'))}, JSON.stringify({ args, cwd: process.cwd(), cwdFiles: fs.readdirSync('.'), env: process.env, request }) + '\\n')
${body}
`
  mkdirSync(join(root, 'bin'))
  const file = join(root, 'bin', name)
  writeFileSync(file, script, { mode: 0o755 })
  return {
    command: [process.execPath, file],
    bin: join(root, 'bin'),
    root,
    calls: () => (existsSync(join(root, 'calls')) ? readFileSync(join(root, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []),
  }
}

/** The body of a fake that prints `answer`, as it is when it is a text. */
export const prints = (answer: unknown): string => `process.stdout.write(${JSON.stringify(typeof answer === 'string' ? answer : JSON.stringify(answer))})`

export function phrase(start: number, end: number, said: string, heard = said): Heard {
  return { start, end, said, heard, words: [] }
}

export function take(changes: Partial<FinishedTake> = {}): FinishedTake {
  return {
    phrases: [
      phrase(1.2, 4, 'oggi ti mostro tre trucchi per il pane'),
      phrase(5, 8.5, 'il primo è la farina', 'il primo e la farila'),
      phrase(9.1, 12, 'il primo è la farina'),
      phrase(13, 14.4, 'questa è andata bene'),
      phrase(20, 24.5, 'il forno va a duecento gradi'),
      phrase(60, 63, 'il forno va a centottanta gradi'),
    ],
    moments: [],
    draft: null,
    project: null,
    ...changes,
  }
}
