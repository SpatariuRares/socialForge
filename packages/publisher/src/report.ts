// The round report, as contracts/queue/schema/report.schema.json describes it.

export type PostponeReason = 'limit' | 'processing' | 'spacing' | 'quiet-hours'

/**
 * Why an item failed, when a reader must act on it, not only show the error.
 * container-kept: its reel container has status PUBLISHED (or one Meta added)
 * while the reel is not on the profile; it is kept so it is never published
 * twice, and the item fails every round until its owner acts.
 */
export type FailureReason = 'container-kept'

export interface Outcome {
  id: string
  media: string
  permalink?: string
}

/** What publishing did with the due items in one round. */
export interface RoundOutcome {
  published: Outcome[]
  already: Outcome[]
  postponed: { id: string; reason: PostponeReason }[]
  failed: { id: string; error: string; reason?: FailureReason }[]
  warnings?: string[]
}

export interface Report extends RoundOutcome {
  version: 1
  /** When the round ran, UTC. Also the file name. */
  at: string
  error?: string
}

/** reports/<at>.json */
export const reportKey = (at: string) => `reports/${at}.json`

/** A round that did nothing: no item touched, no error, no warning. It writes no report. */
export const isEmpty = (report: Report) =>
  report.published.length === 0 &&
  report.already.length === 0 &&
  report.postponed.length === 0 &&
  report.failed.length === 0 &&
  report.error === undefined &&
  (report.warnings ?? []).length === 0
