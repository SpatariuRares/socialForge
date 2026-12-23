import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, test } from 'vitest'
import { findDirector, type DirectorSettings } from '../../src/director/director.ts'
import { fake, folder, phrase, prints, take, type Fake } from './fake.ts'

const GOOD = { notes: [{ kind: 'keep', phrases: [3], text: 'Questa è la versione migliore.' }] }

/** A computer whose PATH holds only the fake. */
const machine = (agent: Fake, env: Record<string, string> = {}) => ({ env: { PATH: agent.bin, SHELL: '/bin/false', ...env }, folders: [] })

async function failure(settings: DirectorSettings, agent?: Fake): Promise<string> {
  const failed = await findDirector(settings, agent && machine(agent)).then((director) => director!.direct(take())).catch((error: Error) => error)
  expect(failed).toMatchObject({ name: 'DirectorError' })
  expect((failed as Error).message).not.toContain('\n')
  return (failed as Error).message
}

const claude = (result: string) => prints({ type: 'result', subtype: 'success', is_error: true, result }) + '; process.exitCode = 1'

// The fakes of the known agents are scripts found on the PATH, which Windows does not run.
describe.skipIf(process.platform === 'win32')('the known agents', () => {
  test('Claude Code runs without tools, settings, extensions or a saved session', async () => {
    const agent = fake(prints({ is_error: false, result: JSON.stringify(GOOD) }), 'claude')
    const director = await findDirector({ agent: 'claude' }, machine(agent, { ANTHROPIC_API_KEY: 'k', KEPT: 'yes' }))
    expect((await director!.direct(take())).agent).toBe('claude')
    const [call] = agent.calls()
    expect(call!.args[call!.args.indexOf('--tools') + 1]).toBe('')
    expect(call!.args).toEqual(expect.arrayContaining(['--safe-mode', '--strict-mcp-config', '--no-session-persistence']))
    expect(call!.request).toContain('Sei il regista')
    expect(call!.env).toMatchObject({ KEPT: 'yes' })
    expect(call!.env).not.toHaveProperty('ANTHROPIC_API_KEY')
  })

  test('Codex checks its login, then runs read-only and without the user\'s settings', async () => {
    const agent = fake(`if (args[0] === 'login') process.exit(0); console.error('thinking'); ${prints(GOOD)}`, 'codex')
    const director = await findDirector({ agent: 'codex' }, machine(agent, { OPENAI_API_KEY: 'k', CODEX_API_KEY: 'k' }))
    expect((await director!.direct(take())).notes).toHaveLength(1)
    const [login, call] = agent.calls()
    expect(login!.args).toEqual(['login', 'status'])
    expect(call!.args[0]).toBe('exec')
    expect(call!.args[call!.args.indexOf('--sandbox') + 1]).toBe('read-only')
    expect(call!.args).toEqual(expect.arrayContaining(['--ephemeral', '--ignore-user-config', '--ignore-rules', 'features.shell_tool=false']))
    expect(call!.request).toContain('Sei il regista')
    expect(call!.env).not.toHaveProperty('OPENAI_API_KEY')
    expect(call!.env).not.toHaveProperty('CODEX_API_KEY')
  })

  test('Agy gets the request as an event and may use no tool', async () => {
    const agent = fake(prints(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: JSON.stringify(GOOD) } }) + '\n'), 'agy')
    const director = await findDirector({ agent: 'agy' }, machine(agent))
    expect((await director!.direct(take())).notes).toHaveLength(1)
    const [call] = agent.calls()
    expect(JSON.parse(call!.request)).toEqual({ event: 'user', message: { content: expect.stringContaining('Sei il regista') } })
    expect(call!.args).toContain('--sandbox')
    expect(JSON.parse(call!.args.at(-1)!).permissions).toMatchObject({ allow: [], deny: expect.arrayContaining(['command(*)', 'read_file(*)', 'write_file(*)']) })
  })

  test('no agent is ever run with its permissions skipped', async () => {
    for (const name of ['claude', 'codex', 'agy'] as const) {
      const agent = fake(`if (args[0] !== 'login') ${prints(GOOD)}`, name)
      await (await findDirector({ agent: name }, machine(agent)))!.direct(take())
      for (const { args } of agent.calls()) expect(args.join(' ')).not.toMatch(/dangerous|bypass|yolo|danger-full-access|always-proceed/i)
    }
  })

  test.each([
    ['claude', claude('Not logged in · Please run /login'), 'Claude Code non è collegato a un account: apri claude e scrivi /login.'],
    ['claude', claude('You\'ve hit your session limit · resets 7pm'), 'Claude Code ha finito la quota disponibile: riprova più tardi.'],
    ['codex', 'process.exit(1)', 'Codex non è collegato a un account: lancia codex login.'],
    [
      'codex',
      'if (args[0] !== \'login\') { console.error(request + "\\nERROR: You\'ve hit your usage limit."); process.exitCode = 1 }',
      'Codex ha finito la quota disponibile: riprova più tardi.',
    ],
    ['agy', 'console.error("Authentication required"); setInterval(() => {}, 1000)', 'Agy non è collegato a un account: apri agy ed entra con il tuo account Google.'],
    ['agy', prints({ event: 'result', result: { status: 'ERROR', error: 'RESOURCE_EXHAUSTED' } }) + '; process.exitCode = 1', 'Agy ha finito la quota disponibile: riprova più tardi.'],
  ] as const)('%s says in one line why it did not answer', async (name, body, message) => {
    expect(await failure({ agent: name }, fake(body, name))).toBe(message)
  })

  test('a login shell finds what is not on the PATH, whatever its profile prints', async () => {
    const agent = fake(prints({ is_error: false, result: JSON.stringify(GOOD) }), 'claude')
    const shell = fake('', 'shell')
    // It reads no standard input, as a shell given its command.
    writeFileSync(join(shell.bin, 'shell'), `#!${process.execPath}\nif (process.argv[2] === '-lc' && process.argv[3] === 'command -v claude') console.log('Ciao!\\n${join(agent.bin, 'claude')}')\n`)
    const director = await findDirector({ agent: 'claude' }, { env: { PATH: '', SHELL: join(shell.bin, 'shell') }, folders: [] })
    expect((await director!.direct(take())).notes).toHaveLength(1)
  })

  test('a known folder is the last place', async () => {
    const agent = fake(prints({ is_error: false, result: JSON.stringify(GOOD) }), 'claude')
    const director = await findDirector({ agent: 'claude' }, { env: { PATH: '', SHELL: '/bin/false' }, folders: [agent.bin] })
    expect((await director!.direct(take())).notes).toHaveLength(1)
  })

  test('an agent that is not on the computer is not replaced by another', async () => {
    expect(await failure({ agent: 'codex' }, fake('', 'claude'))).toBe('Codex non si trova su questo computer: installalo o scegli un altro regista.')
  })
})

test('an agent nobody knows', async () => {
  expect(await failure({ agent: 'toString' as 'claude' })).toContain('non esiste')
  expect(await failure({ agent: [] })).toBe('Il comando del regista è vuoto.')
})

test('a command of the author runs with its arguments in an empty folder, removed afterwards', async () => {
  const agent = fake(prints(GOOD))
  const director = await findDirector({ agent: [...agent.command, '$(echo no)', 'due parole'] })
  expect((await director!.direct(take())).agent).toBe('node')
  const [call] = agent.calls()
  expect(call!.args).toEqual(['$(echo no)', 'due parole'])
  expect(call!.cwdFiles).toEqual([])
  expect(existsSync(call!.cwd)).toBe(false)
})

test('a program that stops tells its last line, not what it repeats of the take', async () => {
  const agent = fake('console.error(request + "\\nboom\\n\\nout of   luck\\n"); process.exitCode = 3')
  expect(await failure({ agent: agent.command })).toBe('node si è fermato con un errore: out of luck')
})

test('a take about quotas and logins is not a problem of the agent', async () => {
  const agent = fake('console.error(request); process.exitCode = 3')
  const director = await findDirector({ agent: agent.command })
  const input = take()
  input.phrases[0]!.said = 'hai finito la quota, not logged in, 401'
  await expect(director!.direct(input)).rejects.toThrow('node si è fermato con un errore.')
})

test('a program that does not read the request', async () => {
  const command = [process.execPath, '-e', 'process.exit(4)']
  const director = await findDirector({ agent: command })
  // More than a pipe holds, so that writing the request fails.
  const phrases = [phrase(0, 1, 'x'.repeat(1_000_000))]
  await expect(director!.direct(take({ phrases }))).rejects.toMatchObject({ name: 'DirectorError' })
})

test('past the timeout the agent is stopped with everything it started', async () => {
  const beats = join(folder(), 'beats')
  const child = `setInterval(() => require('node:fs').appendFileSync(${JSON.stringify(beats)}, '.'), 20)`
  const agent = fake(`require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' }); setInterval(() => {}, 1000)`)
  const director = await findDirector({ agent: agent.command, timeout: 1000 })
  await expect(director!.direct(take())).rejects.toMatchObject({ name: 'DirectorError', message: 'node non ha risposto in 1 secondi.' })
  expect(readFileSync(beats, 'utf8').length).toBeGreaterThan(0)
  await sleep(100)
  const { size } = statSync(beats)
  await sleep(150)
  expect(statSync(beats).size).toBe(size)
})

test('an answer does not wait for what the agent left running', async () => {
  const agent = fake(`require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }).unref(); ${prints(GOOD)}`)
  const director = await findDirector({ agent: agent.command, timeout: 4000 })
  expect((await director!.direct(take())).notes).toHaveLength(1)
})
