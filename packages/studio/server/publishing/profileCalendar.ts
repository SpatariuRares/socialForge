/**
 * The calendar of one profile: its sources, merged, then every step that
 * adds what Studio knows about the posts, in the one order that works. Each
 * consumer takes its own view: the scheduler and the recorder the placed
 * posts, the page the whole calendar, planning the page's calendar with
 * what can be edited. Everything is built per call, so two profiles share no
 * source, cache or mutex.
 */
import type { CalendarPost } from '../../shared/calendar'
import { emptyCalendar, mergeCalendars, type CalendarSource } from './calendar'
import type { ProjectConfig } from './project'
import { readProjectCalendar } from './project'
import { readDatedFolders, type DatedFolder } from './sources/datedFolders'
import { r2QueueSource, readQueueCalendar, type QueueConfig } from './sources/queue'
import { instagramMedia, MEDIA_CACHE_MS, withInstagram, type MediaRead, type MediaReadOptions } from './sources/instagram'
import { withSignals, type SignalsConfig } from './signals'
import { withSameThemeSignal, type SameThemeConfig } from './signals/sameTheme'
import { withCandidates } from './candidates'
import type { CandidatesConfig } from './candidates/config'
import { readCaption, withPostDetails, type PostDetailsOptions } from './details'
import { withAttention, withReadiness, withRenderCheck, withSlideLimit } from './attention'
import type { AttentionConfig } from './attention/config'
import { createPlanner, type Planner, type PlanningConfig } from './planning'
import { withOffers } from './offers'
import { withCollectedReadings, type CollectedReadings } from './collectedReadings'
import { r2CollectorBucket } from './collectorBucket'
import { withCollectorStatus } from './collectorStatus'
import { withFollowList } from './followList'
import { withMediaResolution } from './mediaResolution'
import type { ReadingSchedule } from '../../../../contracts/analytics/follow'
import { localToday } from './signals/days'
import type { R2Config, R2StoreOptions } from './scheduling/r2Store'

export interface ProfileCalendarConfig {
  /** The project's content folder; without it no post is ready and no candidate is offered. */
  project?: ProjectConfig
  datedFolders?: DatedFolder[]
  /** The local queue folder; ignored when `r2` is set. */
  queue?: QueueConfig
  /** The queue on R2: read there instead of the local folder. */
  r2?: R2Config
  signals?: SignalsConfig
  sameTheme?: SameThemeConfig
  attention?: AttentionConfig
  candidates?: CandidatesConfig
  /** Planning on: the candidate pool is offered and `forPlanning` edits the calendar. */
  planning?: PlanningConfig
  /** Where the web app reaches this profile's API, for the preview URLs. */
  apiBase?: string
  timeZone?: string
  /** Today's ISO date in the profile's time zone. */
  today?: () => string
  /** Scheduling is served: its slot times, and the store's media problem if any. */
  scheduling?: { times: string[]; problem?: string }
  /** The slot times a planned post shows, with or without scheduling. */
  slotTimes?: string[]
  /** A post published outside Studio can be recorded. */
  recording?: boolean
  /** When the Insights collector reads the followed posts; 2, 7 and 28 days without it. */
  readingSchedule?: ReadingSchedule
}

export interface ProfileCalendarAdapters {
  /** How R2 is reached (tests pass a simulated S3 API). */
  r2?: R2StoreOptions
  /** The Instagram account: without it the Instagram source is skipped. */
  instagram?: MediaReadOptions
}

export interface ProfileCalendar {
  /** Every source placed, Instagram included, with readiness and attention: what the scheduler and the recorder check. */
  forScheduling: CalendarSource
  /** The whole calendar the page shows, without the planning edits. */
  forDisplay: CalendarSource
  /** Where the post files are, for the scheduler, the recorder and the media reader. */
  files: PostDetailsOptions
  /** The account's media, cached, shared by the calendar and the recorder. */
  instagram?: MediaRead
  /** The collector's readings in the private bucket, with a connected queue. */
  readings?: CollectedReadings
}

type Step = (source: CalendarSource) => CalendarSource

/** Apply the steps in order, skipping the ones a profile does not have. */
function pipeline(source: CalendarSource, steps: (Step | false | undefined)[]): CalendarSource {
  return steps.reduce<CalendarSource>((current, step) => (step ? step(current) : current), source)
}

/** Add fields to every calendar the source returns. */
const adding = (fields: Record<string, unknown>): Step => (source) => async () => ({ ...(await source()), ...fields })

export function createProfileCalendar(config: ProfileCalendarConfig, adapters: ProfileCalendarAdapters = {}): ProfileCalendar {
  const { project, r2, queue, sameTheme, planning, timeZone } = config
  const datedFolders = config.datedFolders ?? []
  const today = config.today
  const signals = config.signals ?? { postsPerDay: 1, reelQuota: 2, horizonDays: 14 }
  const attention = config.attention ?? {
    publishedFolders: datedFolders.filter((folder) => folder.state === 'published').map((folder) => folder.label),
    linkFolders: datedFolders.map(({ label, dir }) => ({ label, dir })),
  }
  const candidates = config.candidates ?? {}
  // Titles, hooks, captions and previews come from the post files, whatever source placed the post.
  const files: PostDetailsOptions = { contentDir: project?.contentDir, states: project?.states, rendersDir: candidates.rendersDir, datedFolders, apiBase: config.apiBase }

  const sources: CalendarSource[] = []
  if (project) sources.push(() => readProjectCalendar(project))
  if (datedFolders.length > 0) sources.push(() => readDatedFolders(datedFolders))
  // The calendar reads the queue where scheduling writes it: R2 when configured, else the local folder.
  if (r2) sources.push(r2QueueSource(r2, adapters.r2))
  else if (queue) sources.push(() => readQueueCalendar(queue))
  const known = sources.length > 0 ? mergeCalendars(sources) : emptyCalendar

  const instagram = adapters.instagram && instagramMedia(adapters.instagram)
  const captionOf = (post: CalendarPost) => readCaption(post, files)
  // With a connected queue, the Insights collector's files in the private bucket (`collectorBucket.ts`).
  const collector = r2 && r2CollectorBucket(r2, adapters.r2, config.readingSchedule)

  const forScheduling = pipeline(known, [
    // Instagram runs after every other source, so its media match their posts.
    instagram && ((source) => withInstagram(source, { media: instagram, timeZone, captionOf })),
    project && ((source) => withReadiness(source, project)),
    (source) => withAttention(source, { ...attention, today }),
    // Each recorded publication is resolved to its media, for its Insights (`mediaResolution.ts`).
    instagram && project && ((source) => withMediaResolution(source, { media: instagram, contentDir: project.contentDir, captionOf, timeZone })),
    // The readings the collector stored are merged into the resolved posts' insights.json (`collectedReadings.ts`).
    instagram && project && collector && ((source) => withCollectedReadings(source, { contentDir: project.contentDir, readings: collector.readings })),
    // The media of the recorded posts become the collector's follow list (`followList.ts`).
    instagram && project && collector && ((source) => withFollowList(source, { media: instagram, contentDir: project.contentDir, follow: collector.follow })),
  ])

  const forDisplay = pipeline(forScheduling, [
    // Why the Insights collector stopped, if it did, with what to do (`collectorStatus.ts`).
    collector && ((source) => withCollectorStatus(source, collector.status)),
    (source) => withPostDetails(source, files),
    // The signals count every placed post, off-plan Instagram posts included.
    (source) => withSignals(source, { ...signals, today }),
    // The slide limit reads the slide counts of the details.
    (source) => withSlideLimit(source, { publishedFolders: attention.publishedFolders, today }),
    // The render check reads the details and the signals.
    (source) => withRenderCheck(source, { today }),
    sameTheme && ((source) => withSameThemeSignal(source, { ...sameTheme, today })),
    project && ((source) => withCandidates(source, {
      ...project, ...candidates, apiBase: config.apiBase, includePool: Boolean(planning), ideas: sameTheme?.ideasFile, sameTheme,
    })),
    Boolean(timeZone || instagram) && adding({ ...(timeZone && { timeZone }), ...(instagram && { instagramRefreshMs: MEDIA_CACHE_MS }) }),
    config.scheduling && adding({ scheduling: { times: config.scheduling.times, ...(config.scheduling.problem && { problem: config.scheduling.problem }) } }),
    config.slotTimes && config.slotTimes.length > 0 && adding({ slotTimes: config.slotTimes }),
    config.recording && adding({ recording: true }),
  ])

  return { forScheduling, forDisplay, files, ...(instagram && { instagram }), ...(collector && { readings: collector.readings }) }
}

export interface PlanningView {
  /** The calendar the page shows, each post with what it offers. */
  load: CalendarSource
  /** The same calendar for a write that already runs in the planner's lane, where `load` would wait on it. */
  offered: CalendarSource
  planner?: Planner
}

/**
 * The last step: planning over the calendar the page shows (as served, with
 * any problem added on the way), so it sees every problem it must lock on,
 * then what each post offers. `today` is the profile's day.
 */
export function forPlanning(display: CalendarSource, planning: PlanningConfig | undefined, today: () => string = localToday): PlanningView {
  if (!planning) {
    const load = async () => withOffers(await display(), { today: today() })
    return { load, offered: load }
  }
  const planner = createPlanner(planning, display)
  return { load: planner.load, offered: planner.offered, planner }
}
