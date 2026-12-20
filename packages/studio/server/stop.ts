/** What `closeOnSignals` needs of the process and of the server: tests pass fakes. */
interface SignalSource {
  on(signal: 'SIGINT' | 'SIGTERM', listener: () => void): unknown
}
interface Closable {
  close(): unknown
}

/**
 * Close the server on the first SIGINT or SIGTERM, letting it drain its
 * writes. The listeners stay: a second Ctrl+C (the terminal sends one to the
 * server and the launcher alike) is ignored instead of killing the process
 * in the middle of a write.
 */
export function closeOnSignals(source: SignalSource, server: Closable): void {
  let closing = false
  const close = () => {
    if (closing) return
    closing = true
    server.close()
  }
  source.on('SIGINT', close)
  source.on('SIGTERM', close)
}
