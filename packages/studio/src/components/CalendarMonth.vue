<script setup lang="ts">
import { computed } from 'vue'
import type { CalendarPost, SameThemePair } from '../../shared/calendar'
import { monthGrid } from '../calendar/monthGrid'

const props = withDefaults(
  defineProps<{
    year: number
    /** 1-12 */
    month: number
    /** ISO date of today, `YYYY-MM-DD`. */
    today: string
    posts?: CalendarPost[]
    /** Same-theme pairs to flag on their posts. */
    sameTheme?: SameThemePair[]
  }>(),
  { posts: () => [], sameTheme: () => [] },
)

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const title = computed(() =>
  new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(props.year, props.month - 1, 1)),
  ),
)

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

const sameThemeFlags = computed(() => {
  const names = new Map(props.posts.map((post) => [post.id, post.name]))
  const apart = (days: number) => (days === 0 ? 'on the same day' : days === 1 ? '1 day apart' : `${days} days apart`)
  const flags = new Map<string, string[]>()
  for (const pair of props.sameTheme) {
    pair.posts.forEach((id, index) => {
      const other = names.get(pair.posts[1 - index]) ?? pair.posts[1 - index]
      const flag = `Same theme "${pair.theme}" as ${other}, ${apart(pair.days)}`
      flags.set(id, [...(flags.get(id) ?? []), flag])
    })
  }
  return flags
})

const postsInMonth = computed(() => {
  const prefix = `${props.year}-${String(props.month).padStart(2, '0')}-`
  return props.posts.filter((post) => post.date.startsWith(prefix))
})
</script>

<template>
  <section class="calendar">
    <h1>{{ title }}</h1>
    <div role="grid" class="grid" :aria-label="title">
      <div role="row" class="row">
        <div v-for="weekday in weekdays" :key="weekday" role="columnheader" class="weekday">
          {{ weekday }}
        </div>
      </div>
      <div v-for="week in weeks" :key="week[0].date" role="row" class="row">
        <div
          v-for="day in week"
          :key="day.date"
          role="gridcell"
          class="day"
          :class="{ outside: !day.inMonth, today: day.date === today }"
          :data-date="day.date"
          :aria-current="day.date === today ? 'date' : undefined"
        >
          <span class="number">{{ day.day }}</span>
          <ul v-if="postsByDate.has(day.date)" class="posts">
            <li
              v-for="post in postsByDate.get(day.date)"
              :key="post.id"
              :title="post.cf"
              :class="['post', post.state, { 'same-theme': sameThemeFlags.has(post.id) }]"
            >
              <span class="name">{{ post.name }}</span>
              <span class="meta">
                <span class="format">{{ post.kind }}</span>
                <span class="state">{{ post.state }}</span>
              </span>
              <span v-for="flag in sameThemeFlags.get(post.id)" :key="flag" class="signal">{{ flag }}</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
    <p v-if="postsInMonth.length === 0" class="empty">No posts in this month.</p>
  </section>
</template>

<style scoped>
.calendar {
  max-width: 960px;
  margin: 0 auto;
  padding: 1.5rem;
}
h1 {
  font-size: 1.5rem;
  font-weight: 600;
  margin: 0 0 1rem;
}
.grid {
  display: grid;
  gap: 1px;
  background: #d9d9de;
  border: 1px solid #d9d9de;
}
.row {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 1px;
}
.weekday {
  background: #f4f4f6;
  padding: 0.5rem;
  font-size: 0.8rem;
  font-weight: 600;
  text-transform: uppercase;
  color: #55555f;
}
.day {
  background: #fff;
  min-height: 6rem;
  padding: 0.5rem;
}
.day.outside {
  background: #fafafb;
  color: #a0a0aa;
}
.day.today .number {
  display: inline-block;
  min-width: 1.6rem;
  padding: 0.1rem 0.3rem;
  border-radius: 999px;
  background: #2f5bea;
  color: #fff;
  text-align: center;
}
.posts {
  list-style: none;
  margin: 0.4rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.3rem;
}
.post {
  padding: 0.25rem 0.4rem;
  border-left: 3px solid #2f5bea;
  background: #eef2fd;
  font-size: 0.8rem;
  line-height: 1.25;
}
.post.published {
  border-left-color: #1f8a4c;
  background: #eaf6ef;
}
.post .name {
  display: block;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.post .meta {
  display: flex;
  gap: 0.4rem;
  color: #55555f;
}
.post.same-theme {
  border-left-color: #c2410c;
}
.post .signal {
  display: block;
  margin-top: 0.2rem;
  color: #9a3412;
  font-size: 0.75rem;
}
.empty {
  margin-top: 1rem;
  color: #55555f;
}
</style>
