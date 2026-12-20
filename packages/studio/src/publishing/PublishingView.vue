<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { TriangleAlert, X } from 'lucide-vue-next'
import type { AttentionItem, Candidate, CalendarData, CalendarPost, CalendarProblem, CalendarSignals, DayCandidates } from '../../shared/calendar'
import CalendarMonth from './components/CalendarMonth.vue'
import WeekSummary from './components/WeekSummary.vue'
import NeedsAttention from './components/NeedsAttention.vue'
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

/** Load the calendar: at start, and again after a post is scheduled or unscheduled. */
async function loadCalendar() {
  try {
    const response = await fetch(api('/api/calendar'))
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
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
    loadError.value = false
  } catch {
    loadError.value = true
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
    <header class="desk">
      <WeekSummary class="summary" :posts="posts" :signals="signals" :today="today" />
      <div class="desk-tags">
        <KeysMenu v-if="credentials?.r2 && credentials.connected" :status="credentials" @changed="keysChanged" />
        <span class="mode">{{ planning && scheduling ? 'Planning and scheduling on' : planning ? 'Planning on' : scheduling ? 'Scheduling on' : 'Scheduling off' }}</span>
      </div>
    </header>
    <ConnectQueue v-if="credentials?.r2 && !credentials.connected" :status="credentials" @changed="keysChanged" />
    <p v-if="loadError" role="alert" class="error">
      <TriangleAlert :size="16" aria-hidden="true" />Could not load the calendar.
    </p>
    <NeedsAttention v-if="attention.length > 0" :items="attention" :posts="posts" />
    <QueueCleanup v-if="scheduling && publishedInQueue" @changed="loadCalendar" />
    <PublishAll v-if="scheduling && today" :posts="posts" :today="today" @changed="loadCalendar" />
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
      :slot-times="slotTimes"
      :planning="planning"
      @changed="loadCalendar"
      @navigate="navigate"
      @today="goToday"
    />
  </main>
</template>

<style scoped>
.publishing {
  --gutter: clamp(1rem, 3vw, 2rem);
}
/* The desk strip: this week at a glance, and what this Studio may change. */
.desk {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1.5rem;
  max-width: 1440px;
  margin: 0 auto;
  padding: 0.85rem var(--gutter);
  border-bottom: 1px solid var(--rule);
  position: relative;
}
.desk-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.mode {
  padding: 0.2rem 0.55rem;
  border: 1px solid var(--ink);
  border-radius: var(--radius-sm);
  font-size: 0.6875rem;
  font-weight: 700;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.error,
.problems {
  max-width: calc(1440px - 2 * var(--gutter));
  margin: 1rem var(--gutter) 0;
  border-radius: var(--radius-md);
  font-size: 0.875rem;
}
@media (min-width: 1504px) {
  .error,
  .problems {
    margin-inline: auto;
  }
}
.error {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 1rem;
  border: 1.5px solid var(--alert);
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
  border: 1.5px solid var(--warn);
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
  font-weight: 750;
  font-stretch: var(--stretch-label);
  letter-spacing: 0.06em;
  text-transform: uppercase;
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
