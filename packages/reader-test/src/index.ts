/**
 * @social-forge/reader-test: the reader test of a ReelForge carousel (reader_test.py and the
 * `variants` command of ReelForge 0.16.0). The commands as functions, the files they read and
 * write, and the seam with the engine: what choice.json means for `check`, `render` and the
 * publication record (choice.ts).
 */

export { chosen, choiceFile, guard, readerSummary } from './choice.ts'
export { main, pickOptions, USAGE, type Io, type Place } from './cli.ts'
export { unifiedDiff } from './difflib.ts'
export { ReaderTestError } from './errors.ts'
export { canonical, type Num } from './py.ts'
export {
  answerOf,
  CHOICE,
  CHOICE_VERSION,
  CHOICES,
  checkJson,
  checkReport,
  combined,
  FOLDER,
  loadChoice,
  maximum,
  passes,
  pick,
  prompt,
  PROMPTS,
  rank,
  rankedScore,
  rankJson,
  rankReport,
  READINGS,
  readerView,
  readingKey,
  ready,
  record,
  recurring,
  revision,
  score,
  settingsOf,
  SIMULATED,
  SLIDE_LISTS,
  status,
  TOP_VISIBLE,
  unpick,
  usable,
  variantNamed,
  variantsFolder,
  type PickOptions,
  type Ranked,
  type Ranking,
  type Run,
  type Status,
  type Variant,
} from './reader-test.ts'
export * as series from './series.ts'
export { zipped, type Member } from './zip.ts'
