#!/usr/bin/env node
/** `forge-mcp`: the MCP server of Social Forge on stdio. Logs go to stderr: stdout is the protocol. */
import { readFileSync } from 'node:fs'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { createServer, skillCatalog } from './server.ts'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
const skills = await skillCatalog()
serveStdio(() => createServer(skills, version))
