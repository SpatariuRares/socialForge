// Ctrl+C reaches both the launcher and the server (one terminal, one process
// group): the server must drain its writes, however many signals arrive.
import { describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import { closeOnSignals } from '../server/stop'
import { signalForwarder } from '../scripts/start.mjs'

describe('the server on a stop signal', () => {
  it('closes once and stays alive on a second Ctrl+C, so a write in progress finishes', () => {
    const process = new EventEmitter()
    let closes = 0
    closeOnSignals(process, { close: () => void closes++ })

    process.emit('SIGINT')
    process.emit('SIGINT')
    process.emit('SIGTERM')

    expect(closes).toBe(1)
    // A listener is still there: Node's default handler, which kills, never runs.
    expect(process.listenerCount('SIGINT')).toBe(1)
    expect(process.listenerCount('SIGTERM')).toBe(1)
  })
})

describe('the launcher on a stop signal', () => {
  it('does not pass on a Ctrl+C from the terminal, which the server already got', () => {
    const sent: string[] = []
    const forward = signalForwarder({ kill: (signal: string) => void sent.push(signal) }, { terminal: true })

    forward('SIGINT')
    forward('SIGTERM')

    expect(sent).toEqual(['SIGTERM'])
  })

  it('passes on each signal once when there is no terminal', () => {
    const sent: string[] = []
    const forward = signalForwarder({ kill: (signal: string) => void sent.push(signal) }, { terminal: false })

    forward('SIGINT')
    forward('SIGINT')
    forward('SIGTERM')

    expect(sent).toEqual(['SIGINT', 'SIGTERM'])
  })
})
