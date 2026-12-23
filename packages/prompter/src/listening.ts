/** The speech engine as the commands use it. It is loaded only when a command listens: `--help` and `align` need no native library. */

import type { ModelPaths, Progress } from './engine/models.ts'
import type { Loading } from './server/parts.ts'
import type { Listener, ListenerEvents } from './types.ts'

/** The tests put their own in place of the models. */
export interface Engine {
  /** Why it cannot run on this computer, in one line; null when it can. */
  unsupported: string | null
  /** Downloads what is missing. */
  models(progress: Progress): Promise<ModelPaths>
  listen(models: ModelPaths, events: ListenerEvents): Promise<Listener>
}

export function unsupportedOn(platform: NodeJS.Platform, arch: string): string | null {
  return platform === 'darwin' && arch !== 'arm64' ? 'the prompter does not run on Macs with an Intel processor: its speech engine has no build for them' : null
}

export const engine: Engine = {
  unsupported: unsupportedOn(process.platform, process.arch),
  async models(progress) {
    const { ensureModels, modelsFolder } = await import('./engine/models.ts')
    return ensureModels(modelsFolder(), progress)
  },
  async listen(models, events) {
    const { createListener } = await import('./engine/listener.ts')
    return createListener({ models }, events)
  },
}

/** One download for whoever asks, each with its own progress. After a failure the next one to ask tries again. */
export function sharedModels(engine: Engine): (loading: Loading) => Promise<ModelPaths> {
  const watching = new Set<Loading>()
  let models: Promise<ModelPaths> | null = null

  async function download(): Promise<ModelPaths> {
    try {
      return await engine.models((_, done, total) => watching.forEach((tell) => tell('scarico i modelli', done, total)))
    } catch (error) {
      models = null
      throw error
    }
  }

  return async (loading) => {
    watching.add(loading)
    try {
      return await (models ??= download())
    } finally {
      watching.delete(loading)
    }
  }
}
