<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CalendarX2, ChevronLeft, ChevronRight } from 'lucide-vue-next'
import type { Candidate, CalendarPost, CalendarSignals, DayCandidates, Format, SameThemePair } from '../../../shared/calendar'
import { PAST_DAY_REFUSAL, POST_STATES, POST_STATE_MEANINGS, shortDay } from '../../../shared/postStates'
import { monthGrid, type GridDay } from '../calendar/monthGrid'
import { daysApart, formatDay, formatLabels, monthTitle } from '../calendar/labels'
import { useMediaQuery } from '../calendar/useMediaQuery'
import CandidateDetails from './CandidateDetails.vue'
import CandidatePool from './CandidatePool.vue'
import DayCandidatesList from './DayCandidates.vue'
import FormatIcon from './FormatIcon.vue'
import PostChip from './PostChip.vue'
import PostDetails from './PostDetails.vue'
import StateBadge from './StateBadge.vue'
import WeekQuota from './WeekQuota.vue'
import { savePlan, type PlanResult } from '../calendar/plan'
import { localMoment, moveQueuedItem } from '../calendar/queueMove'

const props = withDefaults(
  defineProps<{
    year: number
    /** 1-12 */
    month: number
    /** ISO date of today, `YYYY-MM-DD`. */
    today: string
    posts?: CalendarPost[]
    /** Planning signals from the server; none are shown without them. */
    signals?: CalendarSignals
    /** Same-theme pairs to flag on their posts. */
    sameTheme?: SameThemePair[]
    /** Undated posts listed under each empty day; none are shown without them. */
    candidates?: DayCandidates[]
    /** Every candidate, ranked, for "Show all". */
    candidatePool?: Candidate[]
    /** Present when the server can schedule posts: the details panel then shows the schedule control. */
    scheduling?: { times: string[] }
    /** Present when a post published outside Studio can be recorded in the project. */
    recording?: true
    /** The configured times of day, queue or not: the first is a planned post's default slot. */
    slotTimes?: string[]
    planning?: true
  }>(),
  { posts: () => [], sameTheme: () => [] },
)

const emit = defineEmits<{
  /** Move by a number of months, -1 or 1. */
  navigate: [delta: number]
  /** Come back to the month of today. */
  today: []
  /** A post was scheduled or unscheduled: the calendar is stale. */
  changed: []
}>()

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const formats: Format[] = ['reel', 'carousel', 'image']
const planError = ref('')
const planSaving = ref(false)
const activeDrag = ref('')
const hoverDate = ref('')
const savedNotice = ref('')
let noticeTimer: ReturnType<typeof setTimeout> | undefined

function finishDrag() {
  activeDrag.value = ''
  hoverDate.value = ''
}

/** A queued item that has not gone out moves with the scheduler; the server refuses one the publisher is processing. */
function queueMovable(post: CalendarPost): boolean {
  return Boolean(props.scheduling) && post.queueItem !== undefined && post.state === 'queued' && post.time !== undefined
}
function canDrag(post: CalendarPost): boolean {
  return (Boolean(props.planning) && post.editable?.move === true) || queueMovable(post)
}

function beginPostDrag(event: DragEvent, post: CalendarPost) {
  if (!canDrag(post) || !event.dataTransfer) return
  event.dataTransfer.setData('application/x-studio-post', post.id)
  activeDrag.value = `post:${post.id}`
  event.dataTransfer.effectAllowed = 'move'
}
function beginCandidateDrag(id: string) {
  activeDrag.value = 'candidate:' + id
}

/** Unschedule and schedule again as one action, at the same time on the dropped day. */
async function moveQueued(post: CalendarPost, date: string) {
  const at = localMoment(date, post.time ?? '')
  if (!at || !post.queueItem) return
  planSaving.value = true
  planError.value = ''
  try {
    const { moved, problems } = await moveQueuedItem(post.queueItem, at)
    if (!moved) {
      planError.value = problems.join(' ')
      return
    }
    savedNotice.value = `Moved to ${formatDay(date)}, ${post.time}`
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => { savedNotice.value = '' }, 3000)
    emit('changed')
  } catch {
    planError.value = 'Could not move the item.'
  } finally {
    planSaving.value = false
  }
}

async function dropOnDay(event: DragEvent, date: string) {
  const started = activeDrag.value
  finishDrag()
  if (planSaving.value || !started || !event.dataTransfer) return
  if (date < props.today) {
    planError.value = PAST_DAY_REFUSAL
    return
  }
  const postId = event.dataTransfer.getData('application/x-studio-post')
  const queuedPost = props.posts.find((p) => p.id === postId && queueMovable(p))
  if (queuedPost) {
    if (started !== 'post:' + queuedPost.id || queuedPost.date === date) return
    event.preventDefault()
    return moveQueued(queuedPost, date)
  }
  if (!props.planning) return
  const candidateId = event.dataTransfer.getData('application/x-studio-candidate')
  const post = props.posts.find((p) => p.id === postId && p.editable?.move)
  const candidate = props.candidatePool?.find((c) => c.id === candidateId && c.editable?.move)
  if (Boolean(post) === Boolean(candidate)) return
  if (post && (started !== 'post:' + post.id || post.date === date)) return
  if (candidate && started !== 'candidate:' + candidate.id) return
  event.preventDefault()
  const item = post
    ? { id: post.id, date: post.date, current: post.readiness }
    : { id: candidate!.id, current: candidate!.state === 'drafts' ? 'draft' as const : candidate!.state }
  if (item.current !== 'approved' && item.current !== 'draft') return
  planSaving.value = true
  planError.value = ''
  try {
    const result = await savePlan({ ...item, current: item.current }, { date })
    planChanged(result, item.id === selected.value?.id || item.id === selectedCandidate.value?.id)
  } catch (error) {
    planError.value = error instanceof Error ? error.message : 'Could not move this item.'
  } finally {
    planSaving.value = false
  }
}

/** Below this width the month shows as an agenda list. */
const narrow = useMediaQuery('(max-width: 899px)')

const title = computed(() => monthTitle(props.year, props.month))
const monthPrefix = computed(() => `${props.year}-${String(props.month).padStart(2, '0')}-`)
const isCurrentMonth = computed(() => props.today.startsWith(monthPrefix.value))

const weeks = computed(() => monthGrid(props.year, props.month))

const postsByDate = computed(() => {
  const byDate = new Map<string, CalendarPost[]>()
  for (const post of props.posts) {
    const day = byDate.get(post.date)
    if (day) day.push(post)
    else byDate.set(post.date, [post])
  }
  return byDate
})

/** For each flagged post, the themes it shares and one sentence per pair. */
const sameThemeFlags = computed(() => {
  const names = new Map(props.posts.map((post) => [post.id, post.name]))
  const flags = new Map<string, { themes: string[]; sentences: string[] }>()
  for (const pair of props.sameTheme) {
    pair.posts.forEach((id, index) => {
      const other = names.get(pair.posts[1 - index]) ?? pair.posts[1 - index]
      const flag = flags.get(id) ?? { themes: [], sentences: [] }
      if (!flag.themes.includes(pair.theme)) flag.themes.push(pair.theme)
      const sentence = `Same theme "${pair.theme}" as ${other}, ${daysApart(pair.days)}`
      if (!flag.sentences.includes(sentence)) flag.sentences.push(sentence)
      flags.set(id, flag)
    })
  }
  return flags
})

const emptyDays = computed(() => new Map(props.signals?.emptyDays.map((day) => [day.date, day.count])))

const reelsByWeek = computed(() => new Map(props.signals?.weeklyReels.map((week) => [week.week, week.reels])))

const candidatesByDate = computed(() => new Map(props.candidates?.map((day) => [day.date, day.candidates])))

/** A week whose Sunday is before today: its reel count is history, not a warning. */
function isPastWeek(week: GridDay[]): boolean {
  return week[6].date < props.today
}

/** The week that holds today: the only one whose reel count below the quota is a warning. */
function isCurrentWeek(week: GridDay[]): boolean {
  return week[0].date <= props.today && props.today <= week[6].date
}

function emptyNote(count: number): string {
  return count === 0 ? 'No post' : `${count} of ${props.signals?.postsPerDay} posts`
}

const postsInMonth = computed(() => props.posts.filter((post) => post.date.startsWith(monthPrefix.value)))

/** The days of a week the agenda lists: those of the month with a post, a flag, or today. */
function agendaDays(week: GridDay[]) {
  return week
    .map((day, index) => ({ ...day, weekday: weekdays[index] }))
    .filter((day) => day.inMonth && (postsByDate.value.has(day.date) || emptyDays.value.has(day.date) || day.date === props.today))
}

function weekRange(week: GridDay[]): string {
  const label = (day: GridDay) => `${day.day} ${monthNames[Number(day.date.slice(5, 7)) - 1]}`
  return `${label(week[0])} – ${label(week[6])}`
}

const selected = ref<CalendarPost>()
let trigger: HTMLElement | undefined
let followId: string | undefined

// After a reload the open post is the same content in its new version: the queue item of a
// scheduled post takes its place (it lists the post in `alsoIn`), and the other way round.
watch(
  () => props.posts,
  (posts) => {
    if (followId) {
      selected.value = posts.find((post) => post.id === followId)
      selectedCandidate.value = undefined
      followId = undefined
      return
    }
    const open = selected.value
    if (!open) return
    const cfs = new Set([open.cf, ...(open.alsoIn ?? []).map((entry) => entry.cf)])
    selected.value =
      posts.find((post) => post.id === open.id) ??
      posts.find((post) => post.kind === open.kind && [post.cf, ...(post.alsoIn ?? []).map((entry) => entry.cf)].some((cf) => cfs.has(cf))) ??
      open
  },
)

function select(post: CalendarPost, element: HTMLElement) {
  followId = undefined
  if (selected.value?.id === post.id) return close()
  selectedCandidate.value = undefined
  poolOpen.value = false
  selected.value = post
  trigger = element
}

/** The candidate in the details panel, and whether the list of all candidates is open. */
const selectedCandidate = ref<Candidate>()
/** The day a candidate was opened from: its Add to calendar date starts there. */
const candidateDay = ref<string>()
const poolOpen = ref(false)
const panelOpen = computed(() => Boolean(selected.value || selectedCandidate.value || poolOpen.value))
function planChanged(result?: PlanResult, follow = true) {
  if (result) {
    planError.value = ''
    if (result.date) {
      if (follow) followId = result.id
      const [targetYear, targetMonth] = result.date.split('-').map(Number)
      const delta = (targetYear - props.year) * 12 + targetMonth - props.month
      if (delta) emit('navigate', delta)
    }
    savedNotice.value = result.date ? `Saved for ${shortDay(result.date)}` : 'Status updated'
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => { savedNotice.value = '' }, 3000)
  }
  emit('changed')
}

watch(() => props.candidatePool, (items) => {
  const open = selectedCandidate.value
  if (open) selectedCandidate.value = items?.find((candidate) => candidate.id === open.id) ?? items?.find((candidate) => candidate.cf && candidate.cf === open.cf)
})

function selectCandidate(candidate: Candidate, element?: HTMLElement, day?: string) {
  followId = undefined
  candidateDay.value = day
  selected.value = undefined
  poolOpen.value = false
  selectedCandidate.value = candidate
  if (element) trigger = element
}

function showAllCandidates(element: HTMLElement) {
  followId = undefined
  selected.value = undefined
  selectedCandidate.value = undefined
  poolOpen.value = true
  trigger = element
}

function close() {
  followId = undefined
  selected.value = undefined
  selectedCandidate.value = undefined
  poolOpen.value = false
  const target = trigger
  trigger = undefined
  void nextTick(() => target?.isConnected && target.focus())
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && panelOpen.value) close()
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  clearTimeout(noticeTimer)
})
</script>

<template>
  <section class="calendar" :class="{ 'with-details': panelOpen, 'with-pool': poolOpen && planning }">
    <p v-if="savedNotice && !planError" role="status" class="saved-notice">{{ savedNotice }}</p>
    <p v-if="planError" class="plan-error" role="alert">{{ planError }}</p>
    <div class="toolbar">
      <h1>{{ title }}</h1>
      <div class="nav">
        <button type="button" class="button icon-only" aria-label="Previous month" @click="emit('navigate', -1)">
          <ChevronLeft :size="18" aria-hidden="true" />
        </button>
        <button type="button" class="button today-button" :disabled="isCurrentMonth" @click="emit('today')">Today</button>
        <button type="button" class="button icon-only" aria-label="Next month" @click="emit('navigate', 1)">
          <ChevronRight :size="18" aria-hidden="true" />
        </button>
      </div>
      <button
        v-if="planning && candidatePool?.length"
        type="button" class="button open-pool" :aria-expanded="poolOpen"
        @click="poolOpen ? close() : showAllCandidates($event.currentTarget as HTMLElement)"
      >
        Candidates ({{ candidatePool.length }})
      </button>
      <ul class="legend" aria-label="Legend">
        <li v-for="format in formats" :key="format" :class="['legend-format', format]">
          <FormatIcon :kind="format" :size="13" />{{ formatLabels[format] }}
        </li>
      </ul>
    </div>

    <div v-if="narrow" class="agenda" :aria-label="title">
      <section v-for="week in weeks" :key="week[0].date" class="agenda-week">
        <header>
          <h2>{{ weekRange(week) }}</h2>
          <WeekQuota v-if="signals" compact :reels="reelsByWeek.get(week[0].date) ?? 0" :quota="signals.reelQuota" :past="isPastWeek(week)" :current="isCurrentWeek(week)" />
        </header>
        <ol v-if="agendaDays(week).length > 0">
          <li
            v-for="day in agendaDays(week)"
            :key="day.date"
            class="day agenda-day"
            :class="{ today: day.date === today, 'empty-day': emptyDays.has(day.date), 'drop-target': hoverDate === day.date && !!activeDrag }"
            :data-date="day.date"
            @dragenter="activeDrag && (hoverDate = day.date)"
            @dragover="activeDrag && day.date >= today && ($event.preventDefault(), hoverDate = day.date)"
            @dragleave="hoverDate === day.date && (hoverDate = '')"
            @drop="dropOnDay($event, day.date)"
            :aria-current="day.date === today ? 'date' : undefined"
          >
            <div class="agenda-date">
              <span class="weekday">{{ day.weekday }}</span>
              <span class="number">{{ day.day }}</span>
            </div>
            <div class="agenda-content">
              <span v-if="emptyDays.has(day.date)" class="empty-note"><CalendarX2 :size="13" aria-hidden="true" />{{ emptyNote(emptyDays.get(day.date)!) }}</span>
              <DayCandidatesList
                v-if="emptyDays.has(day.date) && candidatesByDate.has(day.date)"
                :candidates="candidatesByDate.get(day.date)!"
                :total="candidatePool?.length"
                :planning="Boolean(planning)"
                @select="(candidate, element) => selectCandidate(candidate, element, day.date)"
                @show-all="showAllCandidates"
                @dragstart="beginCandidateDrag"
                @dragend="finishDrag"
              />
              <ul v-if="postsByDate.has(day.date)" class="posts">
                <PostChip
                  v-for="post in postsByDate.get(day.date)"
                  :key="post.id"
                  :post="post"
                  :same-themes="sameThemeFlags.get(post.id)?.themes"
                  :slot-time="(scheduling?.times ?? slotTimes)?.[0]"
                  :selected="selected?.id === post.id"
                  :draggable="canDrag(post)"
                  :movable="canDrag(post)"
                  @dragstart="beginPostDrag($event, post)"
                  @dragend="finishDrag"
                  @select="select"
                />
              </ul>
              <span v-else-if="!emptyDays.has(day.date)" class="quiet">Nothing scheduled</span>
            </div>
          </li>
        </ol>
        <p v-else class="quiet">Nothing scheduled this week.</p>
      </section>
    </div>

    <div v-else role="grid" class="grid" :class="{ 'has-rail': signals }" :aria-label="title">
      <div class="week head">
        <div role="row" class="row">
          <div v-for="weekday in weekdays" :key="weekday" role="columnheader" class="weekday">{{ weekday }}</div>
        </div>
        <div v-if="signals" class="rail-head" aria-hidden="true">Reels</div>
      </div>
      <div v-for="week in weeks" :key="week[0].date" class="week">
        <div role="row" class="row">
          <div
            v-for="day in week"
            :key="day.date"
            role="gridcell"
            class="day"
            :class="{ outside: !day.inMonth, today: day.date === today, 'empty-day': emptyDays.has(day.date), 'drop-target': hoverDate === day.date && !!activeDrag }"
            :data-date="day.date"
            @dragenter="activeDrag && (hoverDate = day.date)"
            @dragover="activeDrag && day.date >= today && ($event.preventDefault(), hoverDate = day.date)"
            @dragleave="hoverDate === day.date && (hoverDate = '')"
            @drop="dropOnDay($event, day.date)"
            :aria-current="day.date === today ? 'date' : undefined"
          >
            <div class="day-head">
              <span class="number">{{ day.day }}</span>
              <span v-if="emptyDays.has(day.date)" class="empty-note"><CalendarX2 :size="12" aria-hidden="true" />{{ emptyNote(emptyDays.get(day.date)!) }}</span>
            </div>
            <DayCandidatesList
                v-if="emptyDays.has(day.date) && candidatesByDate.has(day.date)"
                :candidates="candidatesByDate.get(day.date)!"
                :total="candidatePool?.length"
                :planning="Boolean(planning)"
                @select="(candidate, element) => selectCandidate(candidate, element, day.date)"
                @show-all="showAllCandidates"
                @dragstart="beginCandidateDrag"
                @dragend="finishDrag"
              />
            <ul v-if="postsByDate.has(day.date)" class="posts">
              <PostChip
                v-for="post in postsByDate.get(day.date)"
                :key="post.id"
                :post="post"
                :same-themes="sameThemeFlags.get(post.id)?.themes"
                :slot-time="(scheduling?.times ?? slotTimes)?.[0]"
                :selected="selected?.id === post.id"
                :draggable="canDrag(post)"
                :movable="canDrag(post)"
                @dragstart="beginPostDrag($event, post)"
                @dragend="finishDrag"
                @select="select"
              />
            </ul>
          </div>
        </div>
        <WeekQuota v-if="signals" :reels="reelsByWeek.get(week[0].date) ?? 0" :quota="signals.reelQuota" :past="isPastWeek(week)" :current="isCurrentWeek(week)" />
      </div>
    </div>
    <p v-if="postsInMonth.length === 0" class="empty">No posts in this month.</p>

    <section class="state-key" aria-labelledby="state-key-title">
      <h2 id="state-key-title">From draft to published</h2>
      <ol aria-label="States">
        <li v-for="state in POST_STATES" :key="state">
          <StateBadge :state="state" :size="11" />
          <span class="meaning">{{ POST_STATE_MEANINGS[state] }}</span>
        </li>
      </ol>
    </section>

    <Transition name="panel">
      <PostDetails
        v-if="selected"
        :key="selected.id"
        class="panel"
        :post="selected"
        :signals="sameThemeFlags.get(selected.id)?.sentences"
        :scheduling="scheduling"
        :recording="recording"
        :slot-times="slotTimes"
        :today="today"
        @changed="planChanged"
        @close="close"
      />
      <CandidateDetails v-else-if="selectedCandidate" :key="`candidate:${selectedCandidate.id}`" class="panel" :candidate="selectedCandidate" :day="candidateDay" :today="today" @close="close" @changed="planChanged" />
      <CandidatePool v-else-if="poolOpen" key="candidate-pool" class="panel" :candidates="candidatePool ?? []" :planning="Boolean(planning)" @close="close" @select="selectCandidate" @dragstart="beginCandidateDrag" @dragend="finishDrag" />
    </Transition>
  </section>
</template>

<style scoped>
.calendar {
  --rail: 5.5rem;
  max-width: 1440px;
  margin: 0 auto;
  padding: 1.25rem clamp(1rem, 3vw, 2rem) 3rem;
}
.saved-notice {
  position: fixed;
  z-index: 20;
  bottom: 1.5rem;
  left: 50%;
  transform: translateX(-50%);
  padding: 0.6rem 1rem;
  border-radius: var(--radius-md);
  background: var(--ink);
  color: var(--on-ink);
  font-size: 0.875rem;
  font-weight: 650;
  box-shadow: 0 10px 30px -12px rgb(21 19 15 / 0.5);
  pointer-events: none;
}
@media (min-width: 900px) {
  .calendar.with-pool {
    width: calc(100% - min(23rem, 26vw));
    margin-left: max(0px, (100% - 1440px - min(23rem, 26vw)) / 2);
    padding-inline: clamp(0.75rem, 2vw, 2rem);
    --rail: 4.5rem;
  }
  .with-pool .panel { width: min(23rem, 26vw); }
}
@media (prefers-reduced-motion: reduce) {
  .calendar .panel { transition: none; }
}
.plan-error { margin: 0 0 .75rem; padding: .65rem .8rem; border: 1.5px solid var(--alert); border-radius: var(--radius-sm); color: var(--alert-ink); background: var(--alert-soft); font-size: .875rem; font-weight: 600; }

/* Toolbar: the month, its navigation, the legend. */
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem 1.25rem;
  margin-bottom: 1.25rem;
}
h1 {
  margin: 0;
  min-width: 9ch;
  font-size: 4rem;
  font-weight: 900;
  font-stretch: var(--stretch-display);
  line-height: 0.85;
  letter-spacing: -0.01em;
  text-transform: uppercase;
}
.nav {
  padding-bottom: 0.15rem;
}
.nav {
  display: flex;
  gap: 0.375rem;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 0.9rem;
  margin: 0 0 0 auto;
  padding: 0 0 0.3rem;
  list-style: none;
  font-size: 0.6875rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ink-soft);
}
.legend li {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
}
.legend-format {
  color: var(--swatch);
}
.legend-format.reel {
  --swatch: var(--format-reel);
}
.legend-format.carousel {
  --swatch: var(--format-carousel);
}
.legend-format.image {
  --swatch: var(--format-image);
}

/* The state key: the sequence of states, one line each, under the month like a newspaper's key. */
.state-key {
  margin-top: 1.5rem;
  padding-top: 0.6rem;
  border-top: 3px solid var(--ink);
}
.state-key h2 {
  margin: 0 0 0.6rem;
  font-size: 0.75rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.state-key ol {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.state-key li {
  display: grid;
  grid-template-columns: 9.5rem minmax(0, 1fr);
  align-items: baseline;
  gap: 0.6rem;
  padding: 0.45rem 0.75rem 0.45rem 0;
  border-bottom: 1px solid var(--rule);
}
.state-key li > :first-child {
  justify-self: start;
}
.state-key .meaning {
  color: var(--ink-soft);
  font-size: 0.8125rem;
  line-height: 1.35;
}
@media (max-width: 1099px) {
  .state-key ol {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 599px) {
  .state-key ol {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* The month grid, with the weekly reel rail on the right. */
.grid {
  border: 1.5px solid var(--ink);
  border-radius: var(--radius-md);
  background: var(--sheet);
  overflow: hidden;
}
.week {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  border-top: 1px solid var(--rule);
}
.week.head {
  border-top: 0;
  background: var(--ink);
}
.has-rail .week {
  grid-template-columns: minmax(0, 1fr) var(--rail);
}
.row {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
}
.weekday,
.rail-head {
  padding: 0.45rem 0.65rem;
  font-size: 0.6875rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--on-ink);
}
.rail-head {
  border-left: 1px solid color-mix(in srgb, var(--on-ink) 25%, transparent);
  text-align: center;
  color: var(--signal);
}
.agenda .weekday {
  color: var(--ink-soft);
}
.day {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  min-width: 0;
  min-height: 7.5rem;
  padding: 0.45rem 0.45rem 0.55rem;
  border-left: 1px solid var(--rule);
}
.row .day:first-child {
  border-left: 0;
}
.day.outside {
  background: var(--sheet-sunk);
}
.day.drop-target { outline: 2px solid var(--ink); outline-offset: -3px; background: var(--signal-soft); }
.day.outside .number {
  color: var(--ink-faint);
  font-weight: 600;
}
.day.outside .posts {
  opacity: 0.7;
}
.day-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem;
  min-height: 1.75rem;
}
.number {
  display: inline-grid;
  place-items: center;
  min-width: 1.75rem;
  height: 1.75rem;
  padding: 0 0.3rem;
  border-radius: var(--radius-sm);
  font-size: 1.25rem;
  font-weight: 850;
  font-stretch: var(--stretch-display);
  font-variant-numeric: tabular-nums;
}
.today .number {
  background: var(--signal);
  color: var(--ink);
  box-shadow: 0 0 0 1.5px var(--ink);
}
.day.today {
  box-shadow: inset 0 3px 0 var(--ink);
}
/* An empty day is a gap to fill: hatched, like an unset column of a page. */
.day.empty-day {
  background:
    repeating-linear-gradient(135deg, transparent 0 7px, color-mix(in srgb, var(--warn) 13%, transparent) 7px 8px),
    var(--sheet);
}
.agenda-day.empty-day {
  padding: 0.85rem 0.9rem;
}
.empty-note {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.05rem 0.3rem;
  background: var(--sheet);
  color: var(--warn);
  font-size: 0.625rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  white-space: nowrap;
}
.posts {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.3rem;
}
.week > :deep(.week-reels) {
  border-left: 1.5px solid var(--ink);
  background: var(--paper);
}
.week > :deep(.week-reels.below-quota) {
  background: var(--warn-soft);
}
.empty {
  margin: 1rem 0 0;
  color: var(--ink-soft);
  font-size: 0.875rem;
}

/* The agenda, on narrow screens. */
.agenda {
  display: grid;
  gap: 1.25rem;
}
.agenda-week header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 0.5rem;
}
.agenda-week h2 {
  margin: 0;
  font-size: 0.75rem;
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink);
}
.agenda-week ol {
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1.5px solid var(--ink);
  border-radius: var(--radius-md);
  background: var(--sheet);
  overflow: hidden;
}
.agenda-day {
  display: grid;
  grid-template-columns: 3rem minmax(0, 1fr);
  gap: 0.75rem;
  min-height: 0;
  padding: 0.75rem;
  border-left: 0;
  border-top: 1px solid var(--rule);
}
.agenda-day:first-child {
  border-top: 0;
}
.agenda-date {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.1rem;
}
.agenda-date .weekday {
  padding: 0;
  font-size: 0.625rem;
}
.agenda-content {
  display: grid;
  gap: 0.4rem;
  align-content: start;
  padding-top: 0.2rem;
}
.agenda-content .empty-note {
  font-size: 0.8125rem;
}
.quiet {
  margin: 0;
  color: var(--ink-soft);
  font-size: 0.8125rem;
}
.agenda-week > .quiet {
  padding: 0.75rem;
  border: 1px dashed var(--rule-strong);
  border-radius: var(--radius-md);
}

/*
 * The side panel (post details, a candidate, the candidate list): a sheet over
 * the grid, which keeps its width so no day or badge is squeezed; a bottom
 * sheet on narrow screens.
 */
.panel {
  position: fixed;
  z-index: 10;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(23rem, 100vw);
  border-left: 1.5px solid var(--ink);
  box-shadow: var(--shadow-panel);
}
.panel-enter-active,
.panel-leave-active {
  transition:
    transform var(--duration) var(--ease),
    opacity var(--duration) var(--ease);
}
.panel-enter-from,
.panel-leave-to {
  transform: translateX(1.5rem);
  opacity: 0;
}
@media (max-width: 899px) {
  .panel {
    top: auto;
    left: 0;
    width: auto;
    max-height: 75vh;
    border-left: 0;
    border-top: 1.5px solid var(--ink);
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    box-shadow: 0 -18px 40px -24px rgb(21 19 15 / 0.45);
  }
  .panel-enter-from,
  .panel-leave-to {
    transform: translateY(1.5rem);
  }
  .legend {
    margin-left: 0;
  }
  h1 {
    font-size: 2.75rem;
  }
}
</style>
