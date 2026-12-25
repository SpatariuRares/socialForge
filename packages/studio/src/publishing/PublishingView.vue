<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { TriangleAlert, X } from 'lucide-vue-next'
import type { AttentionItem, Candidate, CalendarData, CalendarPost, CalendarProblem, CalendarSignals, DayCandidates } from '../../shared/calendar'
import CalendarMonth from './components/CalendarMonth.vue'
import WeekSummary from './components/WeekSummary.vue'
import NeedsAttention from './components/NeedsAttention.vue'
import CalendarReminders from './components/CalendarReminders.vue'
import QueueCleanup from './components/QueueCleanup.vue'
import PublishAll from './components/PublishAll.vue'
import ConnectQueue from './components/ConnectQueue.vue'
import KeysMenu from './components/KeysMenu.vue'
import type { CredentialsStatus } from '../../shared/credentials'
import { todayIn } from '../../shared/timeZone'
import { activeProfile, api } from '../shell/profile'

/** Today in the profile's time zone once the calendar says it, this machine's until then. */
const today = ref(todayIn(undefined))
const currentYear = Number(today.value.slice(0, 4))
const currentMonth = Number(today.value.slice(5, 7))

const year = ref(currentYear)
const month = ref(currentMonth)

function navigate(delta: number) {
  const index = year.value * 12 + (month.value - 1) + delta
  year.value = Math.floor(index / 12)
  month.value = (index % 12) + 1
}

function goToday() {
  year.value = currentYear
  month.value = currentMonth
}

const posts = ref<CalendarPost[]>([])
const signals = ref<CalendarSignals>()
const candidates = ref<DayCandidates[]>()
const candidatePool = ref<Candidate[]>()
const problems = ref<CalendarProblem[]>([])
const attention = ref<AttentionItem[]>([])
/** Present when the server can schedule posts. */
const scheduling = ref<CalendarData['scheduling']>()
const recording = ref<CalendarData['recording']>()
const slotTimes = ref<string[]>()
const planning = ref<CalendarData['planning']>()
/** A published item still in the queue: cleanup can remove it. */
const publishedInQueue = computed(() => posts.value.some((post) => post.queueItem !== undefined && post.state === 'published'))
const problemsDismissed = ref(false)
const showAllProblems = ref(false)
/** The problems listed before "Show all", so the month stays above the fold. */
const PROBLEMS_SHOWN = 3
const shownProblems = computed(() => (showAllProblems.value ? problems.value : problems.value.slice(0, PROBLEMS_SHOWN)))

/** Where the dismissed problem list is remembered: it shows again only when the problems change. */
const DISMISSED_KEY = 'studio:dismissed-problems'
const problemsKey = (list: CalendarProblem[]) =>
  JSON.stringify(list.map((problem) => `${problem.source}:${problem.path}:${problem.message}`).sort())

function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY)
  } catch {
    return null
  }
}

function dismissProblems() {
  problemsDismissed.value = true
  try {
    localStorage.setItem(DISMISSED_KEY, problemsKey(problems.value))
  } catch {
    // Without storage the notice is dismissed until the next reload.
  }
}
const loadError = ref(false)
/** False until the calendar answers once: until then nothing is shown as empty. */
const loaded = ref(false)

const instagramSync = ref(false)
const syncError = ref('')
let refreshMs: number | undefined
let refreshTimer: ReturnType<typeof setTimeout> | undefined
let calendarRequest: AbortController | undefined

function refreshWhenVisible() {
  if (document.hidden) document.addEventListener('visibilitychange', refreshWhenVisible, { once: true })
  else void loadCalendar(true)
}

function cancelCalendarRead() {
  clearTimeout(refreshTimer)
  document.removeEventListener('visibilitychange', refreshWhenVisible)
  calendarRequest?.abort()
}
onBeforeUnmount(cancelCalendarRead)

/** An edit supersedes an automatic read. Start the next interval only after this read finishes. */
async function loadCalendar(automatic = false) {
  cancelCalendarRead()
  calendarRequest = new AbortController()
  const { signal } = calendarRequest
  try {
    const url = api('/api/calendar')
    const response = automatic ? await fetch(url, { signal }) : await fetch(url)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data: CalendarData = await response.json()
    if (signal.aborted) return
    refreshMs = data.instagramRefreshMs
    const problem = data.problems?.find(({ source }) => source === 'instagram')
    loadError.value = false
    // A partial response would turn published posts back into drafts. Explicit edits still reload the plan.
    if (automatic && instagramSync.value && problem) {
      syncError.value = problem.message
      return
    }
    syncError.value = ''
    instagramSync.value = Boolean(refreshMs && !problem)
    posts.value = data.posts
    signals.value = data.signals
    candidates.value = data.candidates
    candidatePool.value = data.candidatePool
    problems.value = data.problems ?? []
    problemsDismissed.value = problems.value.length > 0 && readDismissed() === problemsKey(problems.value)
    attention.value = data.attention ?? []
    scheduling.value = data.scheduling
    recording.value = data.recording
    slotTimes.value = data.slotTimes
    planning.value = data.planning
    activeProfile.timeZone = typeof data.timeZone === 'string' ? data.timeZone : undefined
    today.value = todayIn(activeProfile.timeZone)
    loaded.value = true
  } catch {
    if (!signal.aborted) loadError.value = true
  } finally {
    if (!signal.aborted && refreshMs) refreshTimer = setTimeout(refreshWhenVisible, refreshMs)
  }
}

/** The profile's R2 keys: where they come from, never the keys. Nothing when the server does not say. */
const credentials = ref<CredentialsStatus>()
async function loadCredentials() {
  try {
    const response = await fetch(api('/api/credentials'))
    const data = response.ok ? await response.json() : undefined
    credentials.value = typeof data?.r2 === 'boolean' && typeof data?.store === 'object' ? data : undefined
  } catch {
    credentials.value = undefined
  }
}

/** Keys saved or removed: scheduling connected or disconnected, so the calendar is read again. */
function keysChanged(status: CredentialsStatus) {
  credentials.value = status
  void loadCalendar()
}

onMounted(() => {
  void loadCalendar()
  void loadCredentials()
})
</script>

<template>
  <main class="publishing">
    <p v-if="!loaded && !loadError" role="status" class="loading">Loading the calendar…</p>
    <header v-if="loaded" class="desk">
      <span class="area-title">Publishing</span>
      <div class="desk-tags">
        <KeysMenu v-if="credentials?.r2 && credentials.connected" :status="credentials" @changed="keysChanged" />
        <span class="mode" :class="{ active: (planning || scheduling) && !scheduling?.problem, blocked: scheduling?.problem }" :title="scheduling?.problem">{{ scheduling?.problem ? (planning ? 'Planning on · Scheduling blocked: media address' : 'Scheduling blocked: media address') : planning && scheduling ? 'Planning and scheduling on' : planning ? 'Planning on' : scheduling ? 'Scheduling on' : 'Scheduling off' }}</span>
      </div>
      <CalendarReminders :posts="posts" :today="today" />
      <NeedsAttention v-if="attention.length" :items="attention" :posts="posts" />
      <WeekSummary class="summary" :posts="posts" :signals="signals" :today="today" />
    </header>
    <ConnectQueue v-if="credentials?.r2 && !credentials.connected" :status="credentials" @changed="keysChanged" />
    <p v-if="loadError" role="alert" class="error">
      <TriangleAlert :size="16" aria-hidden="true" />Could not load the calendar.
    </p>
    <p v-else-if="syncError" role="alert" class="error">
      <TriangleAlert :size="16" aria-hidden="true" />Showing the last calendar while Instagram is unavailable. {{ syncError }}
    </p>
    <QueueCleanup v-if="scheduling && publishedInQueue" @changed="loadCalendar" />
    <PublishAll v-if="scheduling && today" :posts="posts" :today="today" :problem="scheduling.problem" @changed="loadCalendar" />
    <section v-if="problems.length > 0 && !problemsDismissed" class="problems" aria-label="Problems">
      <TriangleAlert class="problems-icon" :size="18" aria-hidden="true" />
      <div class="problems-body">
        <h2>Not placed on the calendar</h2>
        <ul>
          <li v-for="problem in shownProblems" :key="`${problem.source}:${problem.path}`">
            <code>{{ problem.path }}</code>: {{ problem.message }} <span class="source">({{ problem.source }})</span>
          </li>
        </ul>
        <button v-if="shownProblems.length < problems.length" type="button" class="show-all" @click="showAllProblems = true">
          Show all {{ problems.length }}
        </button>
      </div>
      <button type="button" class="button icon-only dismiss" aria-label="Dismiss problems" @click="dismissProblems">
        <X :size="16" aria-hidden="true" />
      </button>
    </section>
    <CalendarMonth
      v-if="loaded"
      :year="year"
      :month="month"
      :today="today"
      :posts="posts"
      :signals="signals"
      :same-theme="signals?.sameTheme"
      :candidates="candidates"
      :candidate-pool="candidatePool"
      :scheduling="scheduling"
      :recording="recording"
      :instagram-sync="instagramSync"
      :slot-times="slotTimes"
      :planning="planning"
      @changed="loadCalendar"
      @navigate="navigate"
      @today="goToday"
    />
  </main>
</template>

<style scoped>
.loading {
  margin: 0 0 1rem;
  color: var(--ink-soft);
}
.publishing {
  max-width: 1800px;
  margin: 0 auto;
  padding: 1.4rem var(--gutter) 3rem;
}
.desk, .desk-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
}
.desk {
  position: relative;
  margin-bottom: 1.45rem;
}
.area-title {
  color: var(--ink);
  font-size: 1.5rem;
  line-height: 1.5;
  font-weight: 700;
  letter-spacing: -0.035em;
}
.desk-tags {
  margin-right: auto;
  flex-direction: row-reverse;
}
.mode.blocked { color: var(--alert-ink); }
.mode.blocked::before { background: var(--alert-ink); }
.mode {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.8125rem;
  color: var(--ink-soft);
  font-weight: 500;
}
.mode::before {
  content: '';
  width: 0.48rem;
  height: 0.48rem;
  border-radius: 50%;
  background: var(--ink-faint);
}
.mode.active::before { background: var(--state-published); }
.attention[open], .summary { flex: 1 1 100%; }
.summary { margin-top: 0.45rem; }
.error, .problems {
  margin: 0 0 1rem;
  border-radius: var(--radius-md);
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
@media (max-width: 599px) {
  .publishing { padding-top: 0.85rem; }
  .desk { gap: 0.5rem 0.8rem; margin-bottom: 1rem; }
  .area-title { font-size: 1.25rem; }
  .desk-tags { flex-direction: row; }
  .summary { margin-top: 0.1rem; }
}
.error {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 1rem;
  border: 1px solid var(--alert);
  background: var(--alert-soft);
  color: var(--alert-ink);
  font-weight: 650;
}
.problems {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 0.75rem;
  align-items: start;
  padding: 0.85rem 0.85rem 0.85rem 1rem;
  border: 1px solid color-mix(in srgb, var(--warn) 25%, var(--sheet));
  background: var(--warn-soft);
  color: var(--ink);
}
.problems-icon {
  margin-top: 0.1rem;
  color: var(--warn);
}
.problems h2 {
  margin: 0 0 0.35rem;
  font-size: 0.8125rem;
  font-weight: 650;
}
.problems ul {
  margin: 0;
  padding-left: 1.1rem;
  display: grid;
  gap: 0.2rem;
}
.problems code {
  font-family: inherit;
  font-weight: 650;
  overflow-wrap: anywhere;
}
.source {
  color: var(--ink-soft);
}
.show-all {
  margin-top: 0.4rem;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink);
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.dismiss {
  min-width: 2rem;
  min-height: 2rem;
  border-color: transparent;
  background: transparent;
  color: var(--ink);
}
.dismiss:hover {
  background: var(--ink);
  color: var(--on-ink);
}
</style>
