<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { CalendarPost, CalendarProblem, CalendarSignals, DayCandidates } from '../shared/calendar'
import CalendarMonth from './components/CalendarMonth.vue'

const now = new Date()
const year = now.getFullYear()
const month = now.getMonth() + 1
const today = `${year}-${String(month).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

const posts = ref<CalendarPost[]>([])
const signals = ref<CalendarSignals>()
const candidates = ref<DayCandidates[]>()
const problems = ref<CalendarProblem[]>([])
const loadError = ref(false)

onMounted(async () => {
  try {
    const response = await fetch('/api/calendar')
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    posts.value = data.posts
    signals.value = data.signals
    candidates.value = data.candidates
    problems.value = data.problems ?? []
  } catch {
    loadError.value = true
  }
})
</script>

<template>
  <main>
    <p v-if="loadError" role="alert" class="error">Could not load the calendar.</p>
    <section v-if="problems.length > 0" class="problems" aria-label="Problems">
      <h2>Not placed on the calendar</h2>
      <ul>
        <li v-for="problem in problems" :key="`${problem.source}:${problem.path}`">
          <code>{{ problem.path }}</code>: {{ problem.message }} ({{ problem.source }})
        </li>
      </ul>
    </section>
    <CalendarMonth :year="year" :month="month" :today="today" :posts="posts" :signals="signals" :same-theme="signals?.sameTheme" :candidates="candidates" />
  </main>
</template>

<style scoped>
.error {
  max-width: 960px;
  margin: 1rem auto 0;
  padding: 0.75rem 1.5rem;
  background: #fdecec;
  color: #8a1c1c;
}
.problems {
  max-width: 960px;
  margin: 1rem auto 0;
  padding: 0.75rem 1.5rem;
  background: #fff8e6;
  border-left: 4px solid #e8b84a;
  color: #5c3d00;
  font-size: 0.9rem;
}
.problems h2 {
  margin: 0 0 0.4rem;
  font-size: 1rem;
}
.problems ul {
  margin: 0;
  padding-left: 1.2rem;
}
</style>
