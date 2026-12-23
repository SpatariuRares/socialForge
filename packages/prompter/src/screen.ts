/** Joins the parts for the screen: the store, the take, the speech engine and the director. */

import type { TakeDirector } from './director/director.ts'
import type { ModelPaths } from './engine/models.ts'
import type { Engine } from './listening.ts'
import type { Loading, ScreenParts } from './server/parts.ts'
import { readKnownWords } from './settings.ts'
import { listDrafts, openSession } from './store/index.ts'
import { createTake, KNOWN_WORDS } from './take/index.ts'
import type { Take } from './types.ts'

/** A take with the author's own words, read again each time. */
export const newTake = (): Take => createTake({ knownWords: [...KNOWN_WORDS, ...readKnownWords()] })

interface Screen {
  /** Null: only a trial, nothing is saved. */
  content: string | null
  /** The project whose rules the director reads. */
  project: string | null
  director: TakeDirector | null
  engine: Engine
  models(loading: Loading): Promise<ModelPaths>
  /** Aborted when the prompter closes: a take that waits for the download gives up. */
  closing: AbortSignal
}

export function screenParts({ content, project, director, engine, models, closing }: Screen): ScreenParts {
  const closed = new Promise<never>((_, reject) => {
    closing.addEventListener('abort', () => reject(new Error('il prompter è stato chiuso')), { once: true })
  })
  closed.catch(() => {})
  return {
    drafts: () => (content ? listDrafts(content) : []),
    openSession,
    createTake: newTake,
    async createListener(events, loading) {
      const paths = await Promise.race([models(loading), closed])
      loading('carico i modelli', 0, 0)
      return engine.listen(paths, events)
    },
    director: director && {
      agent: director.agent,
      direct: ({ draft, phrases, moments }) => director.direct({ draft: draft?.folder ?? null, project, phrases, moments }),
    },
  }
}
