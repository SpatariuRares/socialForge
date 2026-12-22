#!/usr/bin/env node
import { gitTransition } from '@social-forge/repository'
import { main } from './cli.ts'

const stderr = (text: string): void => void process.stderr.write(text)

// The moves of approve and mark-published are committed (and pushed, by FORGE_PUSH) with the
// system git: packages/repository.
process.exitCode = await main(
  process.argv.slice(2),
  { stdout: (text) => process.stdout.write(text), stderr },
  { cwd: process.cwd(), onTransition: gitTransition({ say: (line) => stderr(line + '\n') }) },
)
