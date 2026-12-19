<script setup lang="ts">
import { computed } from 'vue'
import type { CalendarPost, CalendarSignals } from '../../shared/calendar'
import { formatDay } from '../calendar/labels'

const props = defineProps<{
  posts: CalendarPost[]
  signals?: CalendarSignals
  /** ISO date of today, `YYYY-MM-DD`. */
  today: string
}>()

/** ISO date `days` after `iso`, read as a calendar day. */
function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/** The Monday and Sunday of the week of today. */
const week = computed(() => {
  const [year, month, day] = props.today.split('-').map(Number)
  const monday = addDays(props.today, -((new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7))
  return { monday, sunday: addDays(monday, 6) }
})

const thisWeek = computed(() => props.posts.filter((post) => post.date >= week.value.monday && post.date <= week.value.sunday))
const done = computed(() => thisWeek.value.filter((post) => post.state === 'published').length)
const planned = computed(() => thisWeek.value.length - done.value)
const reels = computed(() => props.signals?.weeklyReels.find((entry) => entry.week === week.value.monday)?.reels ?? 0)

/** The last day from today on that holds a post not published yet. */
const plannedUntil = computed(() => {
  const last = props.posts
    .filter((post) => post.state !== 'published' && post.date >= props.today)
    .reduce<string | undefined>((latest, post) => (latest === undefined || post.date > latest ? post.date : latest), undefined)
  return last ? formatDay(last).replace(/ \d{4}$/, '') : 'nothing planned'
})
</script>

<template>
  <dl class="week-summary" aria-label="This week">
    <div>
      <dt>Done</dt>
      <dd>{{ done }}</dd>
    </div>
    <div>
      <dt>Planned</dt>
      <dd>{{ planned }}</dd>
    </div>
    <div v-if="signals">
      <dt>Target</dt>
      <dd>{{ signals.postsPerDay * 7 }}</dd>
    </div>
    <div v-if="signals" :class="{ short: reels < signals.reelQuota }">
      <dt>Reels</dt>
      <dd>{{ reels }}/{{ signals.reelQuota }}</dd>
    </div>
    <div class="until">
      <dt>Planned until</dt>
      <dd>{{ plannedUntil }}</dd>
    </div>
  </dl>
</template>

<style scoped>
.week-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.25rem 1rem;
  margin: 0;
  font-size: 0.8125rem;
}
.week-summary > div {
  display: inline-flex;
  align-items: baseline;
  gap: 0.3rem;
}
dt {
  color: var(--color-muted-foreground);
  font-weight: 600;
}
dd {
  margin: 0;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.short dd {
  color: var(--color-accent-strong);
}
</style>
