/**
 * `check` (ReelForge's cli.py `checked`): the rules on copy.json and facts.json of the post,
 * composing it without its projects (the rules of the models and blocks, packages/models), its
 * series, its formats, the assets of its carousel, the reader test (the visible text is the
 * variant picked, packages/reader-test `guard`) and then the project checks of `[checks]`.
 */

import { composed, type Scope } from '../models/index.ts'
import { guard } from '../reader/choice.ts'
import * as series from '../reader/series.ts'
import * as assetsCheck from './assets-check.ts'
import * as checks from './checks.ts'
import { ContentError } from './errors.ts'
import * as postFormats from './post-formats.ts'

/** What `check` needs besides the post: how the project checks are run (a test gives its own)
 * and where the warning of checks that could not run goes. */
export interface CheckOptions {
  spawn?: checks.Spawn
}

/** The rules of post `cf` in `content` (`out` for the reader test): its line when they hold;
 * ContentError with the reasons when not (exit 3 when only project checks could not run, with
 * their message). */
export function checked(cf: string, content: string, out: string, scope: Scope, options: CheckOptions = {}): string {
  const post = composed(cf, scope, content)
  try {
    series.of(post)
  } catch (error) {
    if (error instanceof series.SeriesError) throw new ContentError(`${cf}: ${error.message}`)
    throw error
  }
  if (postFormats.required(cf, content, scope.config).includes('carousel')) assetsCheck.required(cf, post, content, scope)
  guard(cf, content, out, scope.config)
  const config = scope.config
  if (config.checks.length) {
    const report = checks.run(config.checks, cf, config.root, options.spawn)
    if (report.failures.length) throw new ContentError(checks.failureMessage(report, cf))
    if (report.unavailable.length) throw new ContentError(checks.unavailableMessage(report, cf), checks.UNAVAILABLE)
  }
  return `${cf}: the rules hold`
}
