<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { TriangleAlert, X } from 'lucide-vue-next'
import type { AttentionItem, Candidate, CalendarData, CalendarPost, CalendarProblem, CalendarSignals, DayCandidates } from '../shared/calendar'
import CalendarMonth from './components/CalendarMonth.vue'
import WeekSummary from './components/WeekSummary.vue'
import NeedsAttention from './components/NeedsAttention.vue'
import QueueCleanup from './components/QueueCleanup.vue'

const now = new Date()
const currentYear = now.getFullYear()
const currentMonth = now.getMonth() + 1
const today = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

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
    const response = await fetch('/api/calendar')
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
    planning.value = data.planning
    loadError.value = false
  } catch {
    loadError.value = true
  }
}

onMounted(loadCalendar)
</script>

<template>
  <header class="app-bar">
    <span class="brand">
      <svg class="logo" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <rect x="2" y="3" width="20" height="19" rx="4" fill="currentColor" />
        <rect x="5" y="9" width="4" height="4" rx="1" fill="#fff" />
        <rect x="10" y="9" width="4" height="4" rx="1" fill="#fff" opacity="0.55" />
        <rect x="15" y="9" width="4" height="4" rx="1" fill="#fff" opacity="0.55" />
        <rect x="5" y="15" width="4" height="4" rx="1" fill="#fff" opacity="0.55" />
        <rect x="10" y="15" width="4" height="4" rx="1" fill="#fff" />
        <rect x="7" y="1" width="2" height="4" rx="1" fill="currentColor" />
        <rect x="15" y="1" width="2" height="4" rx="1" fill="currentColor" />
      </svg>
      Studio
    </span>
    <WeekSummary class="summary" :posts="posts" :signals="signals" :today="today" />
    <span class="read-only">{{ planning && scheduling ? 'Planning and scheduling on' : planning ? 'Planning on' : scheduling ? 'Scheduling on' : 'Read-only' }}</span>
  </header>
  <main>
    <p v-if="loadError" role="alert" class="error">
      <TriangleAlert :size="16" aria-hidden="true" />Could not load the calendar.
    </p>
    <NeedsAttention v-if="attention.length > 0" :items="attention" :posts="posts" />
    <QueueCleanup v-if="scheduling && publishedInQueue" @changed="loadCalendar" />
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
      :planning="planning"
      @changed="loadCalendar"
      @navigate="navigate"
      @today="goToday"
    />
  </main>
</template>

<style scoped>
.app-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1.5rem;
  max-width: 1440px;
  margin: 0 auto;
  padding: 1rem clamp(1rem, 3vw, 2rem) 0;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 1rem;
  font-weight: 800;
  letter-spacing: -0.01em;
}
.logo {
  color: var(--color-primary-strong);
}
.summary {
  flex: 1 1 auto;
  justify-content: center;
}
@media (max-width: 699px) {
  .summary {
    order: 3;
    flex-basis: 100%;
    justify-content: flex-start;
  }
}
.read-only {
  padding: 0.15rem 0.55rem;
  border: 1px solid var(--color-line-strong);
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-muted-foreground);
}
.error,
.problems {
  max-width: calc(1440px - 2 * clamp(1rem, 3vw, 2rem));
  margin: 1rem clamp(1rem, 3vw, 2rem) 0;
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
  border: 1px solid #fca5a5;
  background: #fef2f2;
  color: #991b1b;
  font-weight: 600;
}
.problems {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 0.75rem;
  align-items: start;
  padding: 0.85rem 0.85rem 0.85rem 1rem;
  border: 1px solid color-mix(in srgb, var(--color-accent) 35%, white);
  background: var(--color-accent-soft);
  color: #7c2d12;
}
.problems-icon {
  margin-top: 0.1rem;
  color: var(--color-accent-strong);
}
.problems h2 {
  margin: 0 0 0.35rem;
  font-size: 0.9375rem;
  font-weight: 700;
}
.problems ul {
  margin: 0;
  padding-left: 1.1rem;
  display: grid;
  gap: 0.2rem;
}
.problems code {
  font-family: inherit;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.source {
  color: #9a3412;
}
.show-all {
  margin-top: 0.4rem;
  padding: 0;
  border: 0;
  background: none;
  color: #7c2d12;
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
  color: #7c2d12;
}
.dismiss:hover {
  background: color-mix(in srgb, var(--color-accent) 12%, white);
  border-color: transparent;
}
</style>
