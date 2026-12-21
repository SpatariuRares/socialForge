<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { CalendarDays, CalendarX2, ChevronLeft, ChevronRight, List, Palette, PanelsTopLeft, Search, SlidersHorizontal } from 'lucide-vue-next'
import { FORMATS, type Candidate, type CalendarPost, type CalendarSignals, type DayCandidates, type Format, type SameThemePair } from '../../../shared/calendar'
import { POST_STATES, POST_STATE_MEANINGS, POST_STATE_NAMES, postState, shortDay, type PostState } from '../../../shared/postStates'
import { follow as followPost } from '../../../shared/postIdentity'
import { dayRefusal } from '../../../shared/postOffers'
import { monthGrid, type GridDay } from '../calendar/monthGrid'
import { daysApart, formatDay, formatLabels, monthTitle } from '../calendar/labels'
import { useMediaQuery } from '../calendar/useMediaQuery'
import { seriesKey, useCardColors } from '../calendar/useCardColors'
import { seriesContext, useEditorialSeries } from '../calendar/editorialSeries'
import CardColors from './CardColors.vue'
import CandidateDetails from './CandidateDetails.vue'
import CandidatePool from './CandidatePool.vue'
import DayCandidatesList from './DayCandidates.vue'
import FormatIcon from './FormatIcon.vue'
import PostChip from './PostChip.vue'
import PostDetails from './PostDetails.vue'
import StateBadge from './StateBadge.vue'
import WeekQuota from './WeekQuota.vue'
import { savePlan, type PlanResult } from '../calendar/plan'
import { moveQueuedItem } from '../calendar/queueMove'

const props = withDefaults(
  defineProps<{
    year: number
    /** 1-12 */
    month: number
    /** ISO date of today, `YYYY-MM-DD`. */
    today: string
    posts?: CalendarPost[]
    seriesCatalog?: string[]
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
    instagramSync?: boolean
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
const colorsOpen = ref(false)
const colorsButton = ref<HTMLButtonElement>()
const editorial = useEditorialSeries(props)
const series = editorial.names
const { colors, assigned, setColor, saved: colorsSaved, resetSeries } = useCardColors(series)
const seriesColor = (item: CalendarPost | Candidate) => assigned.value.get(editorial.current(item))
provide(seriesContext, { ...editorial, color: seriesColor })
const cardColor = (post: CalendarPost) => seriesColor(post) ?? colors.get(post.kind)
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

/** How the post moves to another day, when it offers to: its folder (`plan`) or its queue item (`queue`). */
function movesBy(post: CalendarPost): 'plan' | 'queue' | undefined {
  return post.offers?.move.ok ? post.offers.move.by : undefined
}
function canDrag(post: CalendarPost): boolean {
  return movesBy(post) !== undefined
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

/** Unschedule and schedule again as one action, at the same time on the dropped day: the server keeps the time. */
async function moveQueued(post: CalendarPost, date: string) {
  if (!post.queueItem) return
  planSaving.value = true
  planError.value = ''
  try {
    const { moved, problems } = await moveQueuedItem(post.queueItem, { day: date })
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
  const past = dayRefusal(date, props.today)
  if (past) {
    planError.value = past
    return
  }
  const postId = event.dataTransfer.getData('application/x-studio-post')
  const queuedPost = props.posts.find((p) => p.id === postId && movesBy(p) === 'queue')
  if (queuedPost) {
    if (started !== 'post:' + queuedPost.id || queuedPost.date === date) return
    event.preventDefault()
    return moveQueued(queuedPost, date)
  }
  const candidateId = event.dataTransfer.getData('application/x-studio-candidate')
  const post = props.posts.find((p) => p.id === postId && movesBy(p) === 'plan')
  const candidate = props.candidatePool?.find((c) => c.id === candidateId && c.offers?.move.ok)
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
const agenda = ref(false)

const title = computed(() => monthTitle(props.year, props.month))
const monthPrefix = computed(() => `${props.year}-${String(props.month).padStart(2, '0')}-`)
const calendar = ref<HTMLElement>()

async function focusToday() {
  emit('today')
  await nextTick()
  const day = calendar.value?.querySelector<HTMLElement>('[aria-current="date"]')
  if (day) {
    day.focus({ preventScroll: true })
    day.scrollIntoView?.({ block: 'center' })
  } else {
    calendar.value?.querySelector<HTMLButtonElement>('.clear-filters')?.focus()
  }
}

const weeks = computed(() => monthGrid(props.year, props.month))

const filtersOpen = ref(false)
const query = ref('')
const formatFilter = ref<Format | ''>('')
const stateFilter = ref<PostState | ''>('')
const filterCount = computed(() => [query.value.trim(), formatFilter.value, stateFilter.value].filter(Boolean).length)

function clearFilters() {
  query.value = ''
  formatFilter.value = ''
  stateFilter.value = ''
}

// Filter only the displayed posts. Gaps, targets, warnings and editing use the full calendar.
const matches = computed(() => {
  const search = query.value.trim().toLowerCase()
  if (!filterCount.value) return props.posts
  return props.posts.filter((post) =>
    (!formatFilter.value || post.kind === formatFilter.value) &&
    (!stateFilter.value || postState(post) === stateFilter.value) &&
    (!search || post.name.toLowerCase().includes(search)),
  )
})

const postsByDate = computed(() => {
  const byDate = new Map<string, CalendarPost[]>()
  for (const post of matches.value) {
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

const postsInMonth = computed(() => matches.value.filter((post) => post.date.startsWith(monthPrefix.value)))
const monthCount = computed(() => props.posts.filter((post) => post.date.startsWith(monthPrefix.value)).length)

/** The days of a week the agenda lists: those of the month with a post, a flag, or today. */
function agendaDays(week: GridDay[]) {
  return week
    .map((day, index) => ({ ...day, weekday: weekdays[index] }))
    .filter((day) => day.inMonth && (postsByDate.value.has(day.date) || (!filterCount.value && (emptyDays.value.has(day.date) || day.date === props.today))))
}

const agendaWeeks = computed(() => filterCount.value ? weeks.value.filter((week) => agendaDays(week).length) : weeks.value)

function weekRange(week: GridDay[]): string {
  const label = (day: GridDay) => `${day.day} ${monthNames[Number(day.date.slice(5, 7)) - 1]}`
  return `${label(week[0])} – ${label(week[6])}`
}

const selected = ref<CalendarPost>()
let trigger: HTMLElement | undefined
let followId: string | undefined

// After a reload the open post is the same content in its new version (`follow` of shared/postIdentity, the rule the server uses too).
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
    selected.value = followPost(open, posts) ?? open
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
    if (result.removed) {
      if (follow) close()
    } else if (result.date) {
      if (follow) followId = result.id
      const [targetYear, targetMonth] = result.date.split('-').map(Number)
      const delta = (targetYear - props.year) * 12 + targetMonth - props.month
      if (delta) emit('navigate', delta)
    }
    savedNotice.value = result.removed ? 'Back in the drafts, off the calendar' : result.date ? `Saved for ${shortDay(result.date)}` : 'Status updated'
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
  // Switching views recreates the day buttons while a detail panel can stay open.
  const target = trigger?.isConnected
    ? trigger
    : calendar.value?.querySelector<HTMLElement>('.chip[aria-expanded="true"], .open-pool[aria-expanded="true"]')
  trigger = undefined
  void nextTick(() => target?.isConnected && target.focus())
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (panelOpen.value) close()
  else if (colorsOpen.value) {
    colorsOpen.value = false
    colorsButton.value?.focus()
  }
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  clearTimeout(noticeTimer)
})
</script>

<template>
  <section ref="calendar" class="calendar" :class="{ 'with-details': panelOpen, 'with-pool': poolOpen && planning }">
    <p v-if="savedNotice && !planError" role="status" class="saved-notice">{{ savedNotice }}</p>
    <p v-if="planError" class="plan-error" role="alert">{{ planError }}</p>
    <div class="toolbar">
      <h1 aria-live="polite">{{ title }}</h1>
      <div class="nav">
        <button type="button" class="button icon-only" aria-label="Previous month" @click="emit('navigate', -1)">
          <ChevronLeft :size="18" aria-hidden="true" />
        </button>
        <button type="button" class="button today-button" @click="focusToday">Today</button>
        <button type="button" class="button icon-only" aria-label="Next month" @click="emit('navigate', 1)">
          <ChevronRight :size="18" aria-hidden="true" />
        </button>
      </div>
      <div class="tools">
        <button
          type="button" class="button filters-toggle" aria-controls="post-filters"
          :aria-expanded="filtersOpen" @click="filtersOpen = !filtersOpen"
        >
          <SlidersHorizontal :size="16" aria-hidden="true" />Filters
          <span v-if="filterCount" class="applied">{{ filterCount }}</span>
        </button>
        <button
          ref="colorsButton" type="button" class="button" aria-controls="card-colors" aria-label="Card colors"
          title="Card colors" :aria-expanded="colorsOpen" @click="colorsOpen = !colorsOpen"
        >
          <Palette :size="16" aria-hidden="true" /><span>Colors</span>
        </button>
      </div>
      <div v-if="!narrow" class="views" role="group" aria-label="Calendar view">
        <button type="button" aria-label="Month view" title="Month view" :aria-pressed="!agenda" @click="agenda = false">
          <CalendarDays :size="16" aria-hidden="true" />Month
        </button>
        <button type="button" aria-label="Agenda view" title="Agenda view" :aria-pressed="agenda" @click="agenda = true">
          <List :size="17" aria-hidden="true" />Agenda
        </button>
      </div>
      <button
        v-if="planning && candidatePool?.length"
        type="button" class="button primary open-pool" :aria-expanded="poolOpen"
        @click="poolOpen ? close() : showAllCandidates($event.currentTarget as HTMLElement)"
      >
        <PanelsTopLeft :size="16" aria-hidden="true" /> Candidates ({{ candidatePool.length }})
      </button>
    </div>

    <div v-show="filtersOpen" id="post-filters" role="search" aria-label="Filter this month">
      <label class="search">
        <Search :size="16" aria-hidden="true" />
        <input v-model="query" type="search" aria-label="Search posts" placeholder="Search posts" />
      </label>
      <select v-model="formatFilter" aria-label="Post format">
        <option value="">All formats</option>
        <option v-for="format in FORMATS" :key="format" :value="format">{{ formatLabels[format] }}</option>
      </select>
      <select v-model="stateFilter" aria-label="Post state">
        <option value="">All states</option>
        <option v-for="state in POST_STATES" :key="state" :value="state">{{ POST_STATE_NAMES[state] }}</option>
      </select>
    </div>
    <CardColors v-if="colorsOpen" :colors="colors" :series="editorial.available.value" :label="editorial.label" :assigned="assigned" :saved="colorsSaved" @change="setColor" @reset="resetSeries" />
    <div v-if="filterCount" class="results">
      <span role="status">
        {{ postsInMonth.length ? `${postsInMonth.length} of ${monthCount} posts` : 'No matching posts this month.' }}
      </span>
      <button type="button" class="clear-filters" @click="clearFilters">Clear filters</button>
    </div>

    <div v-if="narrow || agenda" class="agenda" :aria-label="title">
      <section v-for="week in agendaWeeks" :key="week[0].date" class="agenda-week">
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
            :tabindex="day.date === today ? -1 : undefined"
            :aria-label="formatDay(day.date)"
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
                  :style="{ '--fmt': cardColor(post) }"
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
            :tabindex="day.date === today ? -1 : undefined"
            :aria-label="formatDay(day.date)"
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
                :style="{ '--fmt': cardColor(post) }"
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
    <p v-if="!filterCount && postsInMonth.length === 0" class="empty">No posts in this month.</p>

    <section class="state-key" aria-labelledby="state-key-title">
      <h2 id="state-key-title">From draft to published</h2>
      <ul class="legend" aria-label="Legend">
        <li v-for="format in FORMATS" :key="format" :class="format" :style="{ '--fmt': colors.get(format) }">
          <FormatIcon :kind="format" :size="14" />{{ formatLabels[format] }}
        </li>
        <li v-for="name in series" :key="seriesKey(name)" :style="{ '--fmt': assigned.get(name) }">
          {{ editorial.label(name) }}
        </li>
      </ul>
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
        :instagram-sync="instagramSync"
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
  --rail: 4.75rem;
  container-type: inline-size;
}
.saved-notice {
  position: fixed;
  z-index: 20;
  bottom: 1.5rem;
  left: 50%;
  transform: translateX(-50%);
  padding: 0.65rem 1rem;
  border-radius: var(--radius-sm);
  background: var(--ink);
  color: var(--on-ink);
  font-size: 0.875rem;
  box-shadow: var(--shadow-sm);
  pointer-events: none;
}
.plan-error {
  margin: 0 0 0.75rem;
  padding: 0.65rem 0.8rem;
  border-radius: var(--radius-sm);
  color: var(--alert-ink);
  background: var(--alert-soft);
  font-size: 0.875rem;
}

/* Month navigation and view controls */
.toolbar, .nav, .views, .views button, .results, .search, #post-filters {
  display: flex;
  align-items: center;
}
.toolbar, #post-filters {
  flex-wrap: wrap;
  gap: 0.65rem;
  margin-bottom: 1rem;
}
h1 {
  margin: 0 0.45rem 0 0;
  font-size: clamp(1.45rem, 2vw, 2rem);
  font-weight: 680;
  line-height: 1.2;
  letter-spacing: -0.045em;
}
.nav { gap: 0.25rem; }
.nav .icon-only {
  box-shadow: none;
  border-color: transparent;
  background: transparent;
}
.nav .icon-only:hover { background: var(--signal); }
.day:focus-visible { outline-offset: -3px; }
.toolbar .button, .views button {
  min-height: 2.4rem;
  font-size: 0.84375rem;
  gap: 0.45rem;
  font-weight: 570;
}
.tools { display: flex; gap: 0.4rem; margin-left: auto; }
.tools [aria-expanded='true'], .filters-toggle:has(.applied) {
  border-color: var(--brand);
  color: var(--brand-strong);
}
.applied {
  border-radius: 50%;
  min-width: 1.15rem;
  line-height: 1.15rem;
  color: var(--on-ink);
  background: var(--brand);
  font-size: 0.75rem;
}
.views {
  padding: 0.18rem;
  border-radius: 10px;
  background: var(--sheet-sunk);
  border: 1px solid var(--rule);
}
.views button {
  padding: 0 0.7rem;
  min-height: 1.95rem;
  background: transparent;
  color: var(--ink-soft);
  border: 0;
  border-radius: 7px;
  transition: color var(--duration) var(--ease);
}
.views button:hover { color: var(--brand); }
.views button[aria-pressed='true'] {
  color: var(--brand-strong);
  background: var(--sheet);
  box-shadow: 0 1px 4px rgb(34 34 85 / 13%);
}
.search, select {
  min-height: 2.5rem;
  padding: 0.5rem 0.75rem;
  background: var(--sheet);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  font-size: 0.875rem;
}
.search { flex: 1 1 14rem; gap: 0.5rem; min-width: 0; color: var(--ink-faint); }
.search input { flex: 1; background: transparent; padding: 0; border: 0; color: var(--ink); }
.search:focus-within { outline: 2px solid var(--brand); outline-offset: 1px; }
.search input:focus-visible { outline: none; box-shadow: none; }
select { cursor: pointer; }
.results {
  font-size: 0.875rem;
  margin-bottom: 0.75rem;
  gap: 0.75rem;
  flex-wrap: wrap;
  color: var(--ink-soft);
}
.clear-filters {
  padding: 0.25rem 0;
  background: none;
  color: var(--brand-strong);
  border: 0;
  font-weight: 600;
}

/* Month grid */
.grid {
  background: var(--sheet);
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  overflow: hidden;
  box-shadow: var(--shadow-sm);
}
.week {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}
.week + .week { border-top: 1px solid var(--rule); }
.week.head { background: var(--sheet-sunk); }
.has-rail .week { grid-template-columns: minmax(0, 1fr) var(--rail); }
.row {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
}
.weekday, .rail-head {
  color: var(--ink-soft);
  padding: 0.7rem 0.95rem;
  font-size: 0.8125rem;
  font-weight: 600;
}
.rail-head { padding-inline: 0; text-align: center; }
.day {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  min-width: 0;
  min-height: clamp(6.6rem, 13vh, 10.5rem);
  padding: 0.45rem;
}
.day + .day, .week > :deep(.week-reels), .rail-head {
  border-left: 1px solid var(--rule);
}
.day.outside { background: var(--paper); }
.outside .number { color: var(--ink-faint); font-weight: 450; }
.day-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.2rem;
  justify-content: space-between;
}
.number {
  display: inline-grid;
  place-items: center;
  min-width: 1.7rem;
  min-height: 1.7rem;
  border-radius: 50%;
  font-size: 0.875rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.today { background: var(--signal-soft); }
.today .number { color: var(--on-ink); background: var(--brand); }
.grid .today { box-shadow: inset 0 2px var(--brand); }
.day.drop-target {
  background: var(--signal);
  outline: 2px dashed var(--brand);
  outline-offset: -3px;
}
.empty-note {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  color: var(--warn);
  font-size: 0.75rem;
  font-weight: 500;
}
.posts {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.4rem;
}
.week > :deep(.week-reels) { background: var(--paper); }
.week > :deep(.week-reels.below-quota) { background: var(--warn-soft); }
.empty, .quiet { color: var(--ink-faint); font-size: 0.875rem; }

/* Post format and status key */
.state-key {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1rem;
  margin-top: 1.75rem;
}
.state-key h2, .agenda-week h2 { margin: 0; font-size: 1rem; font-weight: 650; }
.legend, .state-key ol, .agenda-week ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.legend { display: flex; gap: 1rem; flex-wrap: wrap; margin-left: auto; }
.legend li { display: flex; align-items: center; gap: 0.35rem; font-size: 0.8125rem; overflow-wrap: anywhere; }
.legend .reel { --fmt: var(--format-reel); }
.legend .carousel { --fmt: var(--format-carousel); }
.legend .image { --fmt: var(--format-image); }
.legend li::before {
  content: '';
  flex: none;
  width: 0.7rem;
  height: 0.7rem;
  background: var(--fmt);
  border: 1px solid rgb(0 0 0 / 15%);
  border-radius: 3px;
}
.state-key ol {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
  border-top: 1px solid var(--rule);
  padding-top: 1rem;
  gap: 1.2rem;
}
.meaning {
  display: block;
  margin-top: 0.35rem;
  color: var(--ink-soft);
  font-size: 0.8125rem;
}

/* Agenda */
.agenda { display: grid; gap: 1.35rem; }
.agenda-week { min-width: 0; }
.agenda-week header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.5rem;
}
.agenda-week h2 { color: var(--ink-soft); font-size: 0.9rem; }
.agenda-week ol {
  border: 1px solid var(--rule);
  border-radius: var(--radius-md);
  background: var(--sheet);
  overflow: hidden;
}
.agenda-day {
  display: grid;
  grid-template-columns: 2.6rem minmax(0, 1fr);
  gap: 0.75rem;
  min-height: 0;
  padding: 0.75rem;
}
.agenda-day + .agenda-day { border-left: 0; border-top: 1px solid var(--rule); }
.agenda-date { display: flex; flex-direction: column; align-items: center; }
.agenda-date .weekday { padding: 0; font-size: 0.75rem; }
.agenda-content { display: grid; gap: 0.4rem; align-content: center; }
.quiet { margin: 0; }
.agenda-week > .quiet {
  padding: 0.75rem;
  border-radius: var(--radius-sm);
  background: var(--sheet-sunk);
}

/* Details overlay and the docked, draggable candidate list. */
.panel {
  position: fixed;
  z-index: 10;
  inset: 0 0 0 auto;
  width: min(26rem, 100vw);
  border-left: 1px solid var(--rule);
  box-shadow: var(--shadow-panel);
  overscroll-behavior: contain;
}
@media (min-width: 900px) {
  .calendar.with-pool {
    margin-right: min(23rem, 27vw);
    --rail: 4rem;
  }
  .with-pool .panel { width: min(23rem, 27vw); }
}
.panel-enter-active, .panel-leave-active {
  transition: transform var(--duration) var(--ease), opacity var(--duration) var(--ease);
}
.panel-enter-from, .panel-leave-to { transform: translateX(1rem); opacity: 0; }
@container (max-width: 57rem) {
  .toolbar { gap: 0.45rem; }
  .views button { padding: 0 0.45rem; }
  .tools .button, .toolbar .open-pool { padding-inline: 0.5rem; }
}
@container (max-width: 53rem) {
  .day:not(.agenda-day) { padding: 0.25rem; }
  .empty-note { font-size: 0.6875rem; }
}
@container (max-width: 41rem) {
  .toolbar { justify-content: space-between; gap: 0.5rem; }
  .nav { gap: 0; margin-left: auto; }
  .tools { margin-left: 0; }
  h1 { margin-right: 0; font-size: clamp(1.125rem, 5.7cqw, 1.45rem); }
  .legend { margin-left: 0; }
  .search { flex-basis: 100%; }
  select { flex: 1 1 8rem; }
}
@container (max-width: 35rem) {
  .toolbar { display: grid; grid-template-columns: minmax(0, 1fr) auto; }
  .tools { justify-self: start; }
  .open-pool { justify-self: end; }
}
@container (max-width: 21rem) {
  .tools [aria-controls="card-colors"] span { display: none; }
  .tools .button, .toolbar .open-pool { gap: 0.3rem; padding-inline: 0.35rem; }
  h1 { font-size: 1.075rem; }
  .nav .button { padding-inline: 0.4rem; }
}
@media (max-width: 899px) {
  .panel {
    inset: auto 0 0;
    width: auto;
    max-height: 85vh;
    max-height: 85dvh;
    border: 0;
    border-radius: 18px 18px 0 0;
    box-shadow: 0 -12px 40px rgb(23 26 65 / 15%);
  }
  .panel-enter-from, .panel-leave-to { transform: translateY(1.5rem); }
}
@media (pointer: coarse) {
  .toolbar .button, .views button, .clear-filters, select { min-height: 2.75rem; }
  .search input, select { font-size: 1rem; }
}
</style>
