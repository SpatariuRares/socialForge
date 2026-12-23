import { uptime } from 'node:os'

/** The uptime may count only whole seconds. */
const SURE_S = 2

/**
 * Seconds that go on while the computer sleeps, which `performance.now()` does not promise. The wall clock is
 * precise, but it can be set while the author records; the uptime cannot, but on macOS it counts whole seconds.
 */
export function steadyClock(wall = () => Date.now() / 1000, up = uptime): () => number {
  let [lastWall, lastUp, seconds] = [wall(), up(), 0]
  return () => {
    const [nowWall, nowUp] = [wall(), up()]
    const passed = nowWall - lastWall
    const sure = nowUp - lastUp
    seconds += Math.abs(passed - sure) < SURE_S ? Math.max(0, passed) : sure
    lastWall = nowWall
    lastUp = nowUp
    return seconds
  }
}
