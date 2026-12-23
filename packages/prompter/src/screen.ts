/** Joins the parts for the screen: the store, the take, the speech engine and the director. */

import type { TakeDirector } from './director/director.ts'
import type { ModelPaths } from './engine/models.ts'
import type { Engine } from './listening.ts'
import type { Loading, ScreenParts } from './server/parts.ts'
import { readKnownWords } from './settings.ts'
import { listDrafts, openSession } from './store/index.ts'
import { Problem, reason } from './problem.ts'
import { createTake, KNOWN_WORDS, type TakeSettings } from './take/index.ts'
import type { Take } from './types.ts'

/** A take with the author's own words, read again each time. */
export const newTake = (pace: Partial<TakeSettings> = {}): Take => createTake({ ...pace, knownWords: [...KNOWN_WORDS, ...readKnownWords()] })

interface Screen {
  /** Null: only a trial, nothing is saved. */
  content: string | null
  /** The project whose rules the director reads. */
  project: string | null
  director: TakeDirector | null
  /** The bands of the pace. */
  pace: Pick<TakeSettings, 'calmUpTo' | 'briskUpTo'>
  engine: Engine
  models(loading: Loading): Promise<ModelPaths>
  /** Aborted when the prompter closes: a take that waits for the download gives up. */
  closing: AbortSignal
  /** Gets, in English, what went wrong in the engine: the page only says what to do. */
  report(message: string): void
}

export function screenParts({ content, project, director, pace, engine, models, closing, report }: Screen): ScreenParts {
  const closed = new Promise<never>((_, reject) => {
    closing.addEventListener('abort', () => reject(new Problem('the prompter was closed', 'Il prompter è stato chiuso.')), { once: true })
  })
  closed.catch(() => {})
  return {
    drafts: () => (content ? listDrafts(content, project) : { folder: null, drafts: [] }),
    openSession,
    createTake: () => newTake(pace),
    async createListener(events, loading) {
      const paths = await Promise.race([models(loading), closed])
      loading('carico i modelli', 0, 0)
      const error = (problem: Problem) => {
        report(problem.message)
        events.error(problem)
      }
      return engine.listen(paths, { ...events, error }).catch((error) => {
        report(reason(error))
        throw error
      })
    },
    director: director && {
      agent: director.agent,
      direct: ({ draft, phrases, moments }) => director.direct({ draft: draft?.folder ?? null, project, phrases, moments }),
    },
  }
}
