// Every test runs away from the real credential store and the real codex and agy: the binding of
// the store throws on use, FORGE_CODEX and FORGE_AGY point at files that do not exist (the lookup
// stops on them before it looks anywhere else), and no test reaches a Provider: their fetch, their
// tools and their keys are the fakes each test gives.
import { vi } from 'vitest'

vi.mock('@napi-rs/keyring', () => {
  class AsyncEntry {
    constructor() {
      throw new Error('the tests never open the real credential store')
    }
  }
  return { AsyncEntry }
})

process.env.FORGE_CODEX = '/nonexistent/forge-media-gen-test/codex'
process.env.FORGE_AGY = '/nonexistent/forge-media-gen-test/agy'
