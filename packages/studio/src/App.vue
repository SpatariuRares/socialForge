<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { CalendarPost, SameThemePair } from '../shared/calendar'
import CalendarMonth from './components/CalendarMonth.vue'

const now = new Date()
const year = now.getFullYear()
const month = now.getMonth() + 1
const today = `${year}-${String(month).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

const posts = ref<CalendarPost[]>([])
const sameTheme = ref<SameThemePair[]>([])
const loadError = ref(false)

onMounted(async () => {
  try {
    const response = await fetch('/api/calendar')
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const calendar = await response.json()
    posts.value = calendar.posts
    sameTheme.value = calendar.sameTheme ?? []
  } catch {
    loadError.value = true
  }
})
</script>

<template>
  <main>
    <p v-if="loadError" role="alert" class="error">Could not load the calendar.</p>
    <CalendarMonth :year="year" :month="month" :today="today" :posts="posts" :same-theme="sameTheme" />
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
</style>
