import { openInBrowser } from './browser.ts'
import { main } from './cli.ts'

const code = await main(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  open: openInBrowser,
  // Only once: a second Ctrl+C ends the process at once.
  stopped: () => new Promise((stop) => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => stop())
  }),
})
// A download or an agent still at work would keep the process alive.
process.stdout.write('', () => process.exit(code))
