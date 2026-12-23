import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { Problem } from '../../src/problem.ts'
import { write } from '../store/support.ts'
import { heard, swallowed } from '../take/support.ts'
import { computer, fakeEngine, run } from './support.ts'

const found = spawnSync('ffmpeg', ['-version']).status === 0

test('--help prints the usage', async () => {
  const help = await run(['--help'])
  expect([help.code, help.err]).toEqual([0, ''])
  expect(help.out).toMatch(/^Usage, from the root of the repository:\n  npm run prompter -- \[--content=<folder>\]/)
  expect(await run(['check', '-h'])).toEqual(help)
})

test.each([
  [['registra'], 'unknown command registra'],
  [['--bogus'], 'unknown option --bogus'],
  [['--content', 'pagina'], '--content needs a value: --content=<value>'],
  [['--content='], '--content needs a value'],
  [['--agent=gpt'], '--agent is claude, codex, agy or off, not gpt'],
  [['--port=abc'], '--port is a number from 0 to 65535, not abc'],
  [['--port=70000'], '--port is a number from 0 to 65535, not 70000'],
  [['check'], 'check takes one recording'],
  [['check', 'a.mp4', 'b.mp4'], 'check takes one recording'],
  [['check', '--session=1', 'a.mp4'], 'unknown option --session=1'],
  [['align', 'post'], 'align takes the post folder and the clip'],
])('%j shows how to use the command', async (argv, message) => {
  computer()
  const { code, out, err } = await run(argv)
  expect([code, out]).toEqual([2, ''])
  expect(err).toMatch(new RegExp(`^${message.replaceAll('[', '\\[')}\nUsage, `))
})

test('a recording, a post or a clip that is not there is told in one line', async () => {
  const { home } = computer()
  expect(await run(['check', 'take1.mp4'])).toEqual({ code: 1, out: '', err: `no recording at ${join(home, 'take1.mp4')}\n` })
  expect(await run(['align', 'post', 'take1.mp4'])).toEqual({ code: 1, out: '', err: `no post folder at ${join(home, 'post')}\n` })
  write(join(home, 'post', 'copy.json'), {})
  expect(await run(['align', 'post', 'take1.mp4'])).toEqual({ code: 1, out: '', err: `no clip at ${join(home, 'take1.mp4')}\n` })
})

describe.skipIf(!found)('check', () => {
  /** Four seconds of a tone, as a video holds it. */
  function recording(home: string) {
    spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=4', join(home, 'take1.m4a')])
    const { engine, phrases, log } = fakeEngine()
    phrases.push(
      heard('Una storia familiare.', 0.5, { slurred: swallowed }),
      heard('Una storia familiare.', 1.7),
      heard('Questa è andata bene.', 3),
    )
    return { engine, log }
  }

  test('prints the moments of a recording with their times, and writes nothing', async () => {
    const { data, home } = computer()
    const { engine, log } = recording(home)
    expect(await run(['check', 'take1.m4a'], engine)).toEqual({
      code: 0,
      out: [
        ' 0:00.5-0:01.5   stumble     «Una storia familiare.»  doubtful: familiare  sounds: «una storia fam»  said again at 0:01.7',
        ' 0:01.7-0:02.7   repetition  «Una storia familiare.»',
        ' 0:03.0-0:04.3   note        «Questa è andata bene.»  keep',
        'Moments: 3',
        '',
      ].join('\n'),
      err: 'Listening to take1.m4a (0:04.0)…\n',
    })
    expect(log.fed).toBeGreaterThan(3.9 * 16_000)
    expect(log.closed).toBe(1)
    expect([readdirSync(data), readdirSync(home)]).toEqual([[], ['take1.m4a']])
  })

  test('--json prints them as in bloopers.json', async () => {
    const { home } = computer()
    const { out } = await run(['check', 'take1.m4a', '--json'], recording(home).engine)
    expect(JSON.parse(out)).toMatchObject({ recording: 'take1.m4a', moments: [{ id: 1, kind: 'stumble', repeated_by: 2, session: [0.5, 1.47] }, { id: 2 }, { id: 3, verdict: 'keep' }] })
  })

  test('says it when some of the recording was not heard', async () => {
    const { home } = computer()
    const { engine } = recording(home)
    const { code, err } = await run(['check', 'take1.m4a'], {
      ...engine,
      listen: async (models, events) => {
        events.error(new Problem('The literal model could not read a phrase: no memory.', 'Una frase non è stata controllata.'))
        return engine.listen(models, events)
      },
    })
    expect([code, err]).toEqual([1, expect.stringContaining('could not read a phrase: no memory.\n')])
  })

  test('tells in one line why the models did not arrive', async () => {
    const { home } = computer()
    const { engine } = recording(home)
    const models = () => Promise.reject(new Error('Cannot download vocab.json: the host answered 503.'))
    expect(await run(['check', 'take1.m4a'], { ...engine, models })).toEqual({ code: 1, out: '', err: 'Cannot download vocab.json: the host answered 503.\n' })
  })
})
